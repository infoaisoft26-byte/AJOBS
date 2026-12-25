// Writes the same Firebase project and document shapes as the live aijobs1.in client.
// The web config below is public by design (it ships in aijobs1.in's own bundle).
import { initializeApp } from "firebase/app";
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword, updateProfile, sendEmailVerification, deleteUser, signOut, type User,
} from "firebase/auth";
import { getFirestore, doc, setDoc, collection, query, where, getDocs, limit } from "firebase/firestore/lite";

const app = initializeApp({
  apiKey: "AIzaSyBOMEbENIjuyau0xviOOo05CWGTkAxOxNQ",
  authDomain: "auth.aijobs1.in",
  projectId: "planning-with-ai-1ea1c",
  storageBucket: "planning-with-ai-1ea1c.firebasestorage.app",
  messagingSenderId: "1011372734924",
  appId: "1:1011372734924:web:cdad468ff04b8132fe8569",
});
// Default app name + IndexedDB persistence = the session aijobs1.in reads on the same origin.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
const db = getFirestore(app);

export const onMainSite = location.origin === "https://aijobs1.in";
export type Input = { name: string; email: string; mobile: string; password: string; role: "candidate" | "recruiter" };

export class FriendlyError extends Error {}

/** Best effort only: Firestore rules may forbid this query, in which case nothing is enforced. */
async function phoneTaken(uid: string, phone: string) {
  const variants = [phone];
  if (phone.startsWith("+91")) variants.push(phone.slice(3), phone.slice(1), "0" + phone.slice(3));
  try {
    const hit = await getDocs(query(collection(db, "users"), where("phone", "in", variants), limit(2)));
    return hit.docs.some((d) => d.id !== uid);
  } catch (e) {
    console.warn("Mobile duplicate check not permitted by database rules", (e as { code?: string }).code);
    return false;
  }
}

async function api(user: User, path: string, body: unknown) {
  if (!onMainSite) return false; // their API sends no CORS headers
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function attribution() {
  const q = new URLSearchParams(location.search);
  const get = (k: string) => q.get(k) || null;
  return {
    gclid: get("gclid"), utm_source: get("utm_source"), utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"), utm_content: get("utm_content"), utm_term: get("utm_term"),
    jobId: get("jobId"), consultancy: get("consultancyId") || get("consultancy"),
  };
}

async function referral(id: string | null) {
  if (!id || !onMainSite) return null;
  try {
    const r = await (await fetch(`/api/consultancy/referral/${encodeURIComponent(id)}`)).json();
    return r?.success && r.consultancy?.id ? { id: String(r.consultancy.id), name: String(r.consultancy.name) } : null;
  } catch {
    return null;
  }
}

async function createCandidate(user: User, input: Input) {
  const a = attribution();
  const ref = await referral(a.consultancy);
  const now = new Date().toISOString();
  const phone = input.mobile;
  const u = ref?.id ?? null, q = ref?.name ?? null;
  const source = u ? "Consultancy Referral" : "Direct Website";
  const profile = {
    uid: user.uid, candidateId: `AIJ-CAN-${user.uid.slice(0, 8).toUpperCase()}`,
    name: input.name, fullName: input.name, email: input.email,
    phone, phoneNumber: phone, mobileNumber: phone, role: "candidate", emailVerified: false,
    verificationStatus: "verified", approvalStatus: "approved", status: "active", accountStatus: "active",
    isActive: true, isApproved: true, approved: true, kycRequired: false, kycStatus: "not_required",
    profileCompleted: false, profileStatus: "incomplete", profileCompletion: 30, onboardingStep: "account_created",
    resumeURL: null, intendedJobId: a.jobId, gclid: a.gclid,
    utm_source: a.utm_source, utm_medium: a.utm_medium, utm_campaign: a.utm_campaign,
    utm_content: a.utm_content, utm_term: a.utm_term,
    acquisitionSource: u ? "consultancy_referral" : a.gclid ? "google_ads" : a.utm_source || "organic",
    registrationMethod: "email", consultancyId: u, consultancyName: q,
    referredByType: u ? "consultancy" : null, referredById: u, referredByName: q,
    registrationSource: source, source, createdAt: now, updatedAt: now, lastLogin: now,
  };
  const extended = {
    ...profile, userId: user.uid, resumeUrl: null, resumeFileName: null,
    skills: [], education: [], experience: [], certifications: [], preferredLocations: [], savedJobIds: [],
  };
  const writes = await Promise.allSettled(
    ([["users", profile], ["candidates", extended], ["candidateProfiles", extended]] as const)
      .map(([c, data]) => setDoc(doc(db, c, user.uid), data, { merge: true })),
  );
  const synced = await api(user, "/api/neon/candidate-sync", { candidate: { ...extended, ...profile } });
  if (writes[0].status === "rejected" && !synced) throw writes[0].reason;
  void api(user, "/api/hire/event", {
    eventName: "candidate_registration_completed", role: "candidate", visitorId: a.gclid || user.uid,
    dedupeKey: `candidate_registration_completed:${user.uid}`,
    marketingAttribution: { source: a.utm_source || (a.gclid ? "google" : "direct"), medium: a.utm_medium || (a.gclid ? "cpc" : "none"), campaign: a.utm_campaign || "", gclid: a.gclid || "" },
  });
}

async function createRecruiter(user: User, input: Input) {
  const now = new Date().toISOString();
  const avatar = `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(input.name)}`;
  await setDoc(doc(db, "users", user.uid), {
    uid: user.uid, name: input.name, email: input.email, phone: input.mobile, role: "recruiter",
    profileImage: avatar, photoURL: avatar, createdAt: now, lastLogin: now,
    verificationStatus: "verified", emailVerified: false, status: "pending_kyc", accountStatus: "pending_kyc",
    isActive: false, isApproved: false, subscription: "Enterprise Access", resumeURL: "",
    profileCompleted: false, companyId: user.uid, subscriptionPlan: "Enterprise Access",
  });
  await Promise.allSettled([
    setDoc(doc(db, "companies", user.uid), { companyId: user.uid, companyName: input.name, email: input.email, createdAt: now }),
    setDoc(doc(db, "employers", user.uid), { userId: user.uid, companyName: input.name, createdAt: now }),
  ]);
  await sendEmailVerification(user).catch((e) => console.warn("Verification email not sent", e.code));
  void api(user, "/api/email/trigger", { triggerType: "recruiter_welcome", email: input.email, recipientName: input.name, recipientRole: "recruiter", userId: user.uid });
}

export async function register(input: Input) {
  const { user } = await createUserWithEmailAndPassword(auth, input.email, input.password);
  try {
    if (await phoneTaken(user.uid, input.mobile)) throw new FriendlyError("This mobile number is already registered. Please log in instead.");
    await updateProfile(user, { displayName: input.name }).catch(() => {});
    await (input.role === "candidate" ? createCandidate : createRecruiter)(user, input);
  } catch (e) {
    // Roll back the login we just created so the person can retry without a half-made account.
    const removed = await deleteUser(user).then(() => true, () => false);
    if (e instanceof FriendlyError) throw e;
    console.error("Profile creation failed", e);
    throw new FriendlyError(removed
      ? "We couldn't save your profile, so no account was created. Please try again."
      : "Your login was created but the profile wasn't saved. Please log in on aijobs1.in to finish.");
  }
  // A session on any other origin is useless to aijobs1.in, so don't leave one behind.
  if (!onMainSite) await signOut(auth);
}
