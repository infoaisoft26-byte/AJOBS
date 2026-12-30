import type { Request, Response } from "express";
import { getFirebaseAuth, getFirestoreDb } from "./firestoreHelper.js";

/**
 * GET /api/recruiter/recommended-candidates?jobId=
 * Matches the caller's own admin-approved job against real candidate profiles.
 * Contact details and resumes are never returned.
 */
const HIRING_ROLES = new Set(["recruiter", "employer", "consultancy"]);
const LIVE_STATUSES = new Set(["approved", "published", "live", "active", "open"]);
const OWNER_FIELDS = ["ownerUid", "createdBy", "recruiterId", "employerId", "consultancyId", "postedBy"];

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const list = (v: any): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [])
    .map((x: any) => String(x?.name ?? x ?? "").trim())
    .filter(Boolean);
const candidateSkills = (c: any) => {
  const s = c.keySkills?.length ? c.keySkills : c.skills?.length ? c.skills : c.technicalSkills;
  return list(Array.isArray(s) || typeof s === "string" ? s : s?.technical);
};
const shortName = (v: unknown) => {
  const [first = "Candidate", ...rest] = String(v || "").trim().split(/\s+/).filter(Boolean);
  return rest.length ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first;
};

export function matchCandidates(job: any, candidates: any[]) {
  const jobSkills = list(job.skillsRequired?.length ? job.skillsRequired : job.skills);
  const title = norm(job.title);
  return candidates
    .map((c) => {
      let skills = candidateSkills(c);
      let role = norm(c.targetRole || c.designation || c.currentJobTitle);
      // Values the old registration forms filled in automatically are not evidence of anything.
      if (["node.js,react,typescript", "javascript,react"].includes(skills.map(norm).sort().join()) && (!role || role === "software engineer")) skills = [];
      if (role === "software engineer" && skills.length === 0) role = "";
      const have = new Set(skills.map(norm));
      const matchedSkills = jobSkills.filter((s) => have.has(norm(s)));
      const roleMatch = Boolean(title && role && role === title);
      if (jobSkills.length ? matchedSkills.length === 0 : !roleMatch) return null;
      return {
        name: shortName(c.fullName || c.name),
        role: String(c.targetRole || c.designation || "") && role ? String(c.targetRole || c.designation) : "",
        location: String(c.preferredLocation || c.location || c.city || ""),
        experience: String(c.totalExperienceYears || c.totalExperience || (typeof c.experience === "string" ? c.experience : "") || ""),
        matchedSkills,
        requiredSkillCount: jobSkills.length,
        score: jobSkills.length ? Math.round((matchedSkills.length / jobSkills.length) * 100) : 100,
        roleMatch,
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .sort((a, b) => b.score - a.score || Number(b.roleMatch) - Number(a.roleMatch))
    .slice(0, 20);
}

async function loadCandidates(db: any) {
  const merged = new Map<string, any>();
  const add = (snap: any) =>
    snap.forEach((d: any) => {
      const data = d.data() || {};
      const previous = merged.get(d.id) || {};
      const filled = Object.fromEntries(
        Object.entries(data).filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length)),
      );
      merged.set(d.id, { ...previous, ...filled });
    });
  add(await db.collection("users").where("role", "==", "candidate").get());
  add(await db.collection("candidates").get());
  add(await db.collection("candidateProfiles").get());
  return [...merged.values()].filter((c) => {
    const role = norm(c.role || "candidate");
    const status = norm(c.accountStatus || c.status);
    return role === "candidate" && !["suspended", "deleted", "blocked", "rejected", "deactivated", "inactive"].includes(status);
  });
}

export async function handleRecommendedCandidatesRoute(req: Request, res: Response): Promise<boolean> {
  const [path, query = ""] = String(req.url || "").split("?");
  if (path.replace(/\/+$/, "") !== "/api/recruiter/recommended-candidates") return false;
  const fail = (status: number, error: string, message: string) => {
    res.status(status).json({ success: false, error, message });
    return true;
  };
  try {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return fail(405, "METHOD_NOT_ALLOWED", "Use GET.");
    const header = String(req.headers.authorization || "");
    if (!header.startsWith("Bearer ")) return fail(401, "UNAUTHORIZED", "Please sign in again.");
    const decoded: any = await getFirebaseAuth().verifyIdToken(header.slice(7).trim(), true);
    const db = getFirestoreDb();
    const userSnap = await db.collection("users").doc(decoded.uid).get();
    const user: any = userSnap.exists ? userSnap.data() || {} : {};
    const role = norm(decoded.role || user.role);
    if (!HIRING_ROLES.has(role) || ["suspended", "blocked", "rejected", "deleted"].includes(norm(user.accountStatus))) {
      return fail(403, "FORBIDDEN", "This account cannot view candidate recommendations.");
    }

    const owned = new Map<string, any>();
    for (const field of OWNER_FIELDS) {
      const snap = await db.collection("jobs").where(field, "==", decoded.uid).limit(100).get();
      snap.forEach((d: any) => owned.set(d.id, d.data() || {}));
    }
    const jobs = [...owned].map(([id, j]) => ({
      id,
      title: String(j.title || "Untitled job"),
      approved: LIVE_STATUSES.has(norm(j.status)),
    }));
    const requested = new URLSearchParams(query).get("jobId") || "";
    if (requested && !owned.has(requested)) return fail(403, "JOB_NOT_OWNED", "You can only view matches for your own jobs.");
    const jobId = requested || jobs.find((j) => j.approved)?.id || jobs[0]?.id || "";
    const approved = Boolean(jobs.find((j) => j.id === jobId)?.approved);
    const rankedMatches = approved ? matchCandidates(owned.get(jobId), await loadCandidates(db)) : [];
    // Give recruiters five real, skill-matched suggestions from the strongest
    // match pool. Shuffle only the qualified pool (never invent candidate records).
    const pool = [...rankedMatches.slice(0, 20)];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const matches = pool.slice(0, 5);
    res.json({
      success: true,
      jobs,
      jobId,
      approved,
      matches,
      recommendationCount: matches.length,
      recommendationMode: "five_randomized_skill_matched_candidates",
      qualifiedPoolSize: rankedMatches.length
    });
    return true;
  } catch (err: any) {
    console.error("[recommended-candidates]", err?.message || err);
    const authError = String(err?.code || "").startsWith("auth/");
    return fail(authError ? 401 : 500, authError ? "UNAUTHORIZED" : "MATCH_FAILED", authError ? "Please sign in again." : "Unable to load recommendations right now.");
  }
}
