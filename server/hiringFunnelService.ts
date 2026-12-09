import crypto from "crypto";
import type { Request, Response } from "express";
import { getFirebaseAuth, getFirestoreDb } from "./firestoreHelper.js";
import { neon } from "@neondatabase/serverless";
import { sendGoogleIndexingNotification } from "./googleIndexingService.js";

const SITE_URL = "https://aijobs1.in";
const ALLOWED_ROLES = new Set(["employer", "recruiter", "consultancy"]);
const EMPLOYMENT_TYPES = new Set(["Full Time", "Part Time", "Contract", "Internship", "Temporary", "Freelance"]);
const WORK_MODES = new Set(["On-site", "Remote", "Hybrid"]);
const INTERVIEW_TYPES = new Set(["Walk-in", "Virtual", "Telephonic", "Office Interview"]);

function text(value: any, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function bool(value: any) { return value === true || value === "true"; }
function number(value: any, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function normalizeRole(value: any) {
  return text(value, 30).toLowerCase().replace(/[\s-]+/g, "_");
}
function slugify(title: string, id: string) {
  const slug = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 70);
  return `${slug || "job"}-${id}`;
}
function sanitizeAttribution(raw: any, landingPage = "/hire") {
  const source = raw || {};
  return {
    source: text(source.source || source.utm_source, 100),
    medium: text(source.medium || source.utm_medium, 100),
    campaign: text(source.campaign || source.utm_campaign, 160),
    content: text(source.content || source.utm_content, 160),
    term: text(source.term || source.utm_term, 160),
    gclid: text(source.gclid, 256),
    fbclid: text(source.fbclid, 256),
    referrer: text(source.referrer, 500),
    landingPage: text(source.landingPage || landingPage, 500),
    firstVisitAt: text(source.firstVisitAt, 64) || new Date().toISOString()
  };
}

async function requireUser(req: Request) {
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw Object.assign(new Error("Authentication required."), { status: 401 });
  try {
    return await getFirebaseAuth().verifyIdToken(token, true);
  } catch {
    throw Object.assign(new Error("Invalid or expired authentication session."), { status: 401 });
  }
}

async function requireHiringUser(req: Request) {
  const decoded = await requireUser(req);
  const db = getFirestoreDb();
  const snap = await db.collection("users").doc(decoded.uid).get();
  if (!snap.exists) throw Object.assign(new Error("Hiring account profile not found."), { status: 403 });
  const profile: any = snap.data() || {};
  const role = normalizeRole(profile.role);
  if (!ALLOWED_ROLES.has(role)) throw Object.assign(new Error("This account is not authorized for hiring workflows."), { status: 403 });
  return { decoded, profile, role, db };
}

async function requireAdmin(req: Request) {
  const decoded = await requireUser(req);
  const db = getFirestoreDb();
  const userSnap = await db.collection("users").doc(decoded.uid).get();
  const adminSnap = await db.collection("admins").doc(decoded.uid).get();
  const role = normalizeRole(userSnap.data()?.role || decoded.role);
  if (!(role === "admin" || role === "superadmin" || role === "super_admin" || adminSnap.exists)) {
    throw Object.assign(new Error("Admin access required."), { status: 403 });
  }
  return { decoded, db, role };
}

async function writeEvent(db: any, uid: string, eventName: string, data: any = {}) {
  const stable = text(data.dedupeKey || `${eventName}:${uid}:${data.jobId || ""}:${data.campaign || ""}`, 300);
  const id = `evt_${crypto.createHash("sha256").update(stable).digest("hex").slice(0, 28)}`;
  const ref = db.collection("marketingEvents").doc(id);
  const snap = await ref.get();
  if (snap.exists) return;
  await ref.set({
    id, eventName, uid, ...data,
    createdAt: new Date().toISOString()
  }, { merge: false });
}

function notificationDoc(userId: string, title: string, message: string, link = "") {
  return {
    userId,
    title,
    message,
    link,
    type: "info",
    read: false,
    createdAt: new Date().toISOString()
  };
}

function publicJobPayload(jobId: string, source: any, owner: any, role: string) {
  const now = new Date().toISOString();
  const hiringFor = text(source.hiringFor || "Own Company", 50);
  const clientMode = role === "consultancy" && hiringFor === "Client Company";
  if (clientMode && !bool(source.authorizationConfirmed)) {
    throw Object.assign(new Error("Client hiring authorization confirmation is required."), { status: 400 });
  }
  const title = text(source.jobTitle || source.title, 160);
  const companyName = text(source.companyName || owner.companyName, 180);
  const location = text(source.jobLocation || source.location, 180);
  const description = text(source.jobDescription || source.description, 12000);
  const skills = Array.isArray(source.requiredSkills)
    ? source.requiredSkills.map((x: any) => text(x, 80)).filter(Boolean).slice(0, 40)
    : text(source.requiredSkills, 1500).split(",").map(v => v.trim()).filter(Boolean).slice(0, 40);
  if (!title || !companyName || !location || !description || !skills.length) {
    throw Object.assign(new Error("Job title, company, location, description and required skills are required."), { status: 400 });
  }
  const employmentType = text(source.employmentType, 40) || "Full Time";
  const workMode = text(source.workMode, 40) || "On-site";
  const interviewType = text(source.interviewType, 60) || "Office Interview";
  if (!EMPLOYMENT_TYPES.has(employmentType)) throw Object.assign(new Error("Invalid employment type."), { status: 400 });
  if (!WORK_MODES.has(workMode)) throw Object.assign(new Error("Invalid work mode."), { status: 400 });
  if (!INTERVIEW_TYPES.has(interviewType)) throw Object.assign(new Error("Invalid interview type."), { status: 400 });
  return {
    id: jobId,
    title,
    jobTitle: title,
    companyName,
    hiringOrganizationName: companyName,
    hiringFor,
    department: text(source.department, 120),
    category: text(source.jobCategory || source.category, 120),
    location,
    jobLocation: location,
    city: text(source.city, 100),
    state: text(source.state, 100),
    country: text(source.country || "IN", 80),
    workMode,
    employmentType,
    type: employmentType,
    openings: Math.max(1, number(source.numberOfOpenings || source.openings, 1)),
    minimumSalary: Math.max(0, number(source.minimumSalary, 0)),
    maximumSalary: Math.max(0, number(source.maximumSalary, 0)),
    salaryPeriod: text(source.salaryPeriod || "YEAR", 40),
    salaryCurrency: "INR",
    minimumExperience: Math.max(0, number(source.minimumExperience, 0)),
    maximumExperience: Math.max(0, number(source.maximumExperience, 0)),
    minimumQualification: text(source.minimumQualification, 180),
    skillsRequired: skills,
    requiredSkills: skills,
    description,
    jobDescription: description,
    jdFileUrl: text(source.jdFileUrl, 2000) || null,
    jdFileName: text(source.jdFileName, 180) || null,
    jdContentType: text(source.jdContentType, 120) || null,
    jdFileSize: Math.max(0, Math.min(number(source.jdFileSize), 10 * 1024 * 1024)) || null,
    jdStoragePath: text(source.jdStoragePath, 500) || null,
    responsibilities: text(source.responsibilities, 7000),
    benefits: text(source.benefits, 4000),
    shift: text(source.shift, 100),
    interviewType,
    hrContactName: text(source.hrContactName, 150),
    hrEmail: text(source.hrEmail, 180).toLowerCase(),
    hrMobile: text(source.hrMobile, 40),
    applyDeadline: text(source.applicationDeadline, 40),
    expiryDate: text(source.jobExpiryDate || source.applicationDeadline, 40),
    validThrough: text(source.jobExpiryDate || source.applicationDeadline, 40),
    clientCompanyName: clientMode ? text(source.clientCompanyName, 180) : "",
    clientContactPerson: clientMode ? text(source.clientContactPerson, 160) : "",
    clientWebsite: clientMode ? text(source.clientWebsite, 300) : "",
    hiringRequirementReference: clientMode ? text(source.hiringRequirementReference, 200) : "",
    authorizationDocumentUrl: clientMode ? text(source.authorizationDocumentUrl, 1000) : "",
    authorizationConfirmed: clientMode ? true : false,
    authorizationConfirmedAt: clientMode ? now : null,
    authorizationConfirmedBy: clientMode ? owner.uid : null,
    ownerUid: owner.uid,
    createdBy: owner.uid,
    postedBy: owner.uid,
    postedByName: text(owner.name, 160),
    postedByEmail: text(owner.email, 180),
    postedByPhone: text(owner.phone, 40),
    submittedByRole: role,
    employerId: role === "employer" ? owner.uid : null,
    recruiterId: role === "recruiter" ? owner.uid : null,
    consultancyId: role === "consultancy" ? owner.uid : null,
    status: "pending_review",
    approvalStatus: "pending_review",
    approved: false,
    adminApprovalRequired: true,
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: "",
    changesRequestedMessage: "",
    candidateFeePolicyConfirmed: true,
    applicationCount: 0,
    applicantsCount: 0,
    viewsCount: 0,
    createdAt: now,
    updatedAt: now,
    submittedAt: now,
    googleIndexing: { status: "NOT_SUBMITTED", submittedAt: null, lastAttemptAt: null, response: null, error: null }
  };
}

async function mirrorHiringRegistrationToNeon(input: { uid:string; role:string; name:string; email:string; phone:string; companyName:string; attribution:any; profile:any; leadId:string; createdAt:string }) {
  if (!process.env.DATABASE_URL) return;
  try {
    const sql = neon(process.env.DATABASE_URL);
    const profile = input.profile || {};
    await sql`INSERT INTO app_users (id,email,display_name,role,status,source_ref,profile,created_at,updated_at,synced_at)
      VALUES (${input.uid},${input.email},${input.name},${input.role},'active',${input.uid},${JSON.stringify(profile)}::jsonb,${input.createdAt}::timestamptz,now(),now())
      ON CONFLICT (id) DO UPDATE SET email=EXCLUDED.email,display_name=EXCLUDED.display_name,role=EXCLUDED.role,status='active',profile=EXCLUDED.profile,updated_at=now(),synced_at=now()`;
    await sql`INSERT INTO crm_leads (id,source,source_ref,lead_type,name,email,phone,company,status,last_activity_at,payload,created_at,updated_at)
      VALUES (${input.leadId},'AIJOBS Hiring Registration',${input.uid},${input.role},${input.name},${input.email},${input.phone},${input.companyName},'New',now(),${JSON.stringify({role:input.role,attribution:input.attribution})}::jsonb,${input.createdAt}::timestamptz,now())
      ON CONFLICT (id) DO UPDATE SET lead_type=EXCLUDED.lead_type,name=EXCLUDED.name,email=EXCLUDED.email,phone=EXCLUDED.phone,company=EXCLUDED.company,payload=EXCLUDED.payload,updated_at=now()`;
    await sql`INSERT INTO activity_events (id,user_id,role,event_name,source,occurred_at,attribution,metadata)
      VALUES (${"hiring_registration:" + input.uid},${input.uid},${input.role},'hiring_registration_completed','hire_portal',now(),${JSON.stringify(input.attribution)}::jsonb,${JSON.stringify({leadId:input.leadId,companyName:input.companyName})}::jsonb)
      ON CONFLICT (id) DO UPDATE SET occurred_at=now(),attribution=EXCLUDED.attribution,metadata=EXCLUDED.metadata`;
  } catch (error:any) {
    console.warn("[Hiring Neon sync] Registration mirror deferred:",error?.message || error);
  }
}

export async function handleHiringFunnelApi(req: Request, res: Response): Promise<boolean> {
  const path = String(req.url || "").split("?")[0].replace(/\/+$/, "") || "/";
  if (!path.startsWith("/api/hire")) return false;
  try {
    if (req.method === "POST" && path === "/api/hire/bootstrap") {
      const decoded = await requireUser(req);
      const db = getFirestoreDb();
      const role = normalizeRole(req.body?.role);
      if (!ALLOWED_ROLES.has(role)) return void res.status(400).json({ success: false, error: "Invalid hiring role." }) as any;
      const userRef = db.collection("users").doc(decoded.uid);
      const existing = await userRef.get();
      const currentRole = normalizeRole(existing.data()?.role);
      if (existing.exists && currentRole && currentRole !== role) {
        return void res.status(409).json({ success: false, error: `This Firebase account is already registered as ${currentRole}. Use the matching portal.` }) as any;
      }
      const now = new Date().toISOString();
      const name = text(req.body?.name || decoded.name || decoded.email?.split("@")[0], 160);
      const companyName = text(req.body?.companyName, 180);
      const phone = text(req.body?.phone, 40);
      const attribution = sanitizeAttribution(req.body?.marketingAttribution, "/hire");
      const profile = {
        uid: decoded.uid,
        name,
        email: text(decoded.email, 180).toLowerCase(),
        phone,
        role,
        companyName,
        accountStatus: "active",
        status: "active",
        verificationStatus: decoded.email_verified ? "verified" : "email_pending",
        emailVerified: decoded.email_verified === true,
        isActive: true,
        isApproved: true,
        profileCompleted: false,
        marketingAttribution: attribution,
        plan: "FREE",
        createdAt: existing.data()?.createdAt || now,
        updatedAt: now
      };
      await db.runTransaction(async (tx: any) => {
        const creditRef = db.collection("jobCredits").doc(decoded.uid);
        const creditSnap = await tx.get(creditRef);
        tx.set(userRef, profile, { merge: true });
        if (!creditSnap.exists) {
          tx.set(creditRef, {
            uid: decoded.uid,
            freeCredits: 1,
            paidCredits: 0,
            usedCredits: 0,
            plan: "FREE",
            firstFreeCreditGrantedAt: now,
            updatedAt: now
          });
        }
        const roleRef = db.collection(role === "consultancy" ? "consultancies" : role === "recruiter" ? "recruiters" : "employers").doc(decoded.uid);
        tx.set(roleRef, { ...profile, userId: decoded.uid }, { merge: true });
        const companyRef = db.collection("companies").doc(decoded.uid);
        tx.set(companyRef, { companyId: decoded.uid, ownerUid: decoded.uid, companyName, officialEmail: profile.email, officialPhone: phone, createdAt: now, updatedAt: now }, { merge: true });
      });
      const leadId = `lead_hiring_${crypto.createHash("sha256").update(decoded.uid).digest("hex").slice(0, 24)}`;
      await mirrorHiringRegistrationToNeon({
        uid: decoded.uid, role, name, email: profile.email, phone, companyName,
        attribution, profile, leadId, createdAt: profile.createdAt
      });
      await Promise.all([
        writeEvent(db, decoded.uid, "registration_completed", {
          role,
          campaign: attribution.campaign,
          source: attribution.source,
          medium: attribution.medium,
          content: attribution.content,
          term: attribution.term,
          gclid: attribution.gclid,
          landingPage: attribution.landingPage,
          dedupeKey: `registration_completed:${decoded.uid}`
        }),
        db.collection("leads").doc(leadId).set({
          id: leadId,
          leadId,
          userId: decoded.uid,
          role,
          fullName: name,
          candidateName: name,
          email: profile.email,
          candidateEmail: profile.email,
          mobile: phone,
          phone,
          candidatePhone: phone,
          companyName,
          source: attribution.source || (attribution.gclid ? "google_ads" : "direct"),
          medium: attribution.medium || (attribution.gclid ? "cpc" : "web"),
          campaign: attribution.campaign || "Organic / Direct",
          content: attribution.content || "",
          term: attribution.term || "",
          gclid: attribution.gclid || "",
          landingPage: attribution.landingPage || "/hire",
          referrer: attribution.referrer || "",
          firstVisitAt: attribution.firstVisitAt,
          registeredAt: now,
          status: "new",
          assignedTo: "",
          nextFollowUpAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          adminNotes: "Hiring lead created automatically from AIJOBS registration.",
          createdAt: existing.data()?.createdAt || now,
          updatedAt: now
        }, { merge: true })
      ]);
      return void res.json({ success: true, profile, leadId, jobCredits: { freeCredits: 1 }, message: "Welcome to AIJOBS. You have received 1 FREE Job Posting Credit." }) as any;
    }

    if (req.method === "GET" && path === "/api/hire/me") {
      const { decoded, profile, db } = await requireHiringUser(req);
      const [creditsSnap, companySnap] = await Promise.all([
        db.collection("jobCredits").doc(decoded.uid).get(),
        db.collection("companies").doc(decoded.uid).get()
      ]);
      return void res.json({ success: true, profile, jobCredits: creditsSnap.data() || {}, company: companySnap.data() || {} }) as any;
    }

    if (req.method === "POST" && path === "/api/hire/company") {
      const { decoded, db, role } = await requireHiringUser(req);
      const now = new Date().toISOString();
      const company = {
        companyId: decoded.uid,
        ownerUid: decoded.uid,
        companyName: text(req.body?.companyName, 180),
        companyLogo: text(req.body?.companyLogo, 1000),
        industry: text(req.body?.industry, 160),
        companySize: text(req.body?.companySize, 100),
        website: text(req.body?.website, 400),
        companyAddress: text(req.body?.companyAddress, 500),
        city: text(req.body?.city, 120),
        state: text(req.body?.state, 120),
        country: text(req.body?.country || "India", 100),
        companyDescription: text(req.body?.companyDescription, 5000),
        gstNumber: text(req.body?.gstNumber, 40),
        registrationNumber: text(req.body?.registrationNumber, 80),
        officialEmail: text(req.body?.officialEmail, 180).toLowerCase(),
        officialPhone: text(req.body?.officialPhone, 40),
        profileCompleted: true,
        updatedAt: now
      };
      if (!company.companyName || !company.industry || !company.officialEmail || !company.officialPhone) {
        return void res.status(400).json({ success: false, error: "Company name, industry, official email and phone are required." }) as any;
      }
      await Promise.all([
        db.collection("companies").doc(decoded.uid).set(company, { merge: true }),
        db.collection("users").doc(decoded.uid).set({ companyName: company.companyName, companyProfileCompleted: true, updatedAt: now }, { merge: true })
      ]);
      if (process.env.DATABASE_URL) {
        try {
          const sql = neon(process.env.DATABASE_URL);
          await sql`INSERT INTO organization_profiles (id,owner_uid,role,company_name,industry,company_size,website,company_address,city,state,country,gst_number,registration_number,official_email,official_phone,company_description,profile_completed,marketing_attribution,profile,updated_at,synced_at)
            VALUES (${decoded.uid},${decoded.uid},${role},${company.companyName},${company.industry},${company.companySize},${company.website},${company.companyAddress},${company.city},${company.state},${company.country},${company.gstNumber},${company.registrationNumber},${company.officialEmail},${company.officialPhone},${company.companyDescription},true,'{}'::jsonb,${JSON.stringify(company)}::jsonb,now(),now())
            ON CONFLICT (id) DO UPDATE SET role=EXCLUDED.role,company_name=EXCLUDED.company_name,industry=EXCLUDED.industry,company_size=EXCLUDED.company_size,website=EXCLUDED.website,company_address=EXCLUDED.company_address,city=EXCLUDED.city,state=EXCLUDED.state,country=EXCLUDED.country,gst_number=EXCLUDED.gst_number,registration_number=EXCLUDED.registration_number,official_email=EXCLUDED.official_email,official_phone=EXCLUDED.official_phone,company_description=EXCLUDED.company_description,profile_completed=true,profile=EXCLUDED.profile,updated_at=now(),synced_at=now()`;
        } catch (error:any) { console.warn("[Hiring Neon sync] Company profile mirror deferred:",error?.message || error); }
      }
      await writeEvent(db, decoded.uid, "company_profile_completed", { dedupeKey: `company_profile_completed:${decoded.uid}` });
      return void res.json({ success: true, company }) as any;
    }

    if (req.method === "POST" && path === "/api/hire/job") {
      const { decoded, profile, role, db } = await requireHiringUser(req);
      const companySnap = await db.collection("companies").doc(decoded.uid).get();
      if (!companySnap.exists || companySnap.data()?.profileCompleted !== true) {
        return void res.status(428).json({ success: false, code: "COMPANY_PROFILE_REQUIRED", error: "Complete your company profile before submitting your first job." }) as any;
      }
      const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
      const job = publicJobPayload(jobId, req.body || {}, { ...profile, uid: decoded.uid }, role);
      const creditRef = db.collection("jobCredits").doc(decoded.uid);
      const subscriptionRef = db.collection("subscriptions").doc(`sub_${decoded.uid}`);
      const jobRef = db.collection("jobs").doc(jobId);
      const requiresPaidPlan = role === "recruiter" || role === "consultancy";
      await db.runTransaction(async (tx: any) => {
        const [creditSnap, subscriptionSnap] = await Promise.all([
          tx.get(creditRef),
          requiresPaidPlan ? tx.get(subscriptionRef) : Promise.resolve(null as any)
        ]);
        const credits: any = creditSnap.data() || {};
        const nowIso = new Date().toISOString();

        if (requiresPaidPlan) {
          const subscription: any = subscriptionSnap?.data?.() || {};
          const status = text(subscription.status, 30).toLowerCase();
          const paymentStatus = text(subscription.paymentStatus, 30).toLowerCase();
          const expiresAt = text(subscription.expiresAt, 64);
          const expired = expiresAt ? new Date(expiresAt).getTime() <= Date.now() : false;
          if (!subscriptionSnap?.exists || status !== "active" || paymentStatus !== "paid" || expired) {
            throw Object.assign(new Error("An active paid Recruiter/Consultancy plan is required before posting jobs."), {
              status: 402,
              code: "ACTIVE_PAID_PLAN_REQUIRED"
            });
          }

          const jobPostLimit = Math.max(0, number(subscription.jobPostLimit, 0));
          const jobPostsUsed = Math.max(0, number(subscription.jobPostsUsed, 0));
          if (jobPostLimit > 0 && jobPostsUsed >= jobPostLimit) {
            throw Object.assign(new Error("Your plan job-posting limit has been reached. Please renew or upgrade your plan."), {
              status: 402,
              code: "JOB_POST_LIMIT_REACHED"
            });
          }

          Object.assign(job, {
            planAccessVerified: true,
            subscriptionId: text(subscription.subscriptionId || `sub_${decoded.uid}`, 120),
            planId: text(subscription.planId, 120),
            planName: text(subscription.planName, 180),
            paymentStatus: "paid",
            subscriptionStatus: "active",
            planVerifiedAt: nowIso
          });

          tx.set(jobRef, job);
          tx.set(subscriptionRef, {
            jobPostsUsed: jobPostsUsed + 1,
            updatedAt: nowIso
          }, { merge: true });
          tx.set(creditRef, {
            paidCredits: jobPostLimit,
            usedCredits: jobPostsUsed + 1,
            plan: text(subscription.planName || subscription.planId || "PAID", 180),
            subscriptionId: text(subscription.subscriptionId || `sub_${decoded.uid}`, 120),
            updatedAt: nowIso
          }, { merge: true });
          return;
        }

        const available = number(credits.freeCredits) + number(credits.paidCredits) - number(credits.usedCredits);
        if (!creditSnap.exists || available < 1) throw Object.assign(new Error("No job posting credits available."), { status: 402 });
        tx.set(jobRef, job);
        tx.set(creditRef, { usedCredits: number(credits.usedCredits) + 1, updatedAt: nowIso }, { merge: true });
      });
      if (process.env.DATABASE_URL) {
        try {
          const sql = neon(process.env.DATABASE_URL);
          await sql`INSERT INTO jobs (id,owner_uid,recruiter_id,employer_id,consultancy_id,title,company_name,status,location,created_at,source_ref,payload,synced_at)
            VALUES (${jobId},${decoded.uid},${role === "recruiter" ? decoded.uid : null},${role === "employer" ? decoded.uid : null},${role === "consultancy" ? decoded.uid : null},${text(job.title,240)},${text(job.companyName || companySnap.data()?.companyName,240)},'pending_review',${text(job.location || job.city,240)},now(),${jobId},${JSON.stringify(job)}::jsonb,now())
            ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,company_name=EXCLUDED.company_name,status=EXCLUDED.status,location=EXCLUDED.location,payload=EXCLUDED.payload,updated_at=now(),synced_at=now()`;
        } catch (error:any) { console.warn("[Hiring Neon sync] Job mirror deferred:",error?.message || error); }
      }
      await Promise.all([
        writeEvent(db, decoded.uid, "job_submitted", { jobId, role, dedupeKey: `job_submitted:${jobId}` }),
        writeEvent(db, decoded.uid, "first_job_credit_used", { jobId, role, dedupeKey: `first_job_credit_used:${decoded.uid}` }),
        db.collection("notifications").add(notificationDoc(decoded.uid, "Job submitted for verification", `Your job “${job.title}” has been submitted for Admin review.`, `/jobs/${jobId}`))
      ]);
      return void res.status(201).json({ success: true, jobId, status: "pending_review", message: "Your job has been submitted for verification." }) as any;
    }

    if (req.method === "GET" && path === "/api/hire/jobs") {
      const { decoded, profile, db } = await requireHiringUser(req);
      const linkedConsultancyId = text(profile.consultancyId || profile.assignedConsultancyId || profile.parentConsultancyId, 160);
      const snap = await db.collection("jobs").get();
      const jobs = snap.docs
        .map((d: any) => ({ id: d.id, ...d.data() }))
        .filter((job: any) => {
          const directOwners = [
            job.ownerUid, job.createdBy, job.postedBy, job.employerId,
            job.recruiterId, job.consultancyId, job.jobOwnerUid,
            job.assignedRecruiterId
          ].filter(Boolean);
          const assignedRecruiters = [
            ...(Array.isArray(job.recruiterIds) ? job.recruiterIds : []),
            ...(Array.isArray(job.assignedRecruiterIds) ? job.assignedRecruiterIds : [])
          ];
          return directOwners.includes(decoded.uid) ||
            assignedRecruiters.includes(decoded.uid) ||
            Boolean(linkedConsultancyId && job.consultancyId === linkedConsultancyId);
        })
        .sort((a: any, b: any) => String(b.createdAt || b.submittedAt || "").localeCompare(String(a.createdAt || a.submittedAt || "")));
      return void res.json({ success: true, jobs }) as any;
    }

    if (req.method === "GET" && path === "/api/hire/admin/queue") {
      const { db } = await requireAdmin(req);
      const snap = await db.collection("jobs").get();
      const jobs = snap.docs.map((d: any) => ({ id: d.id, ...d.data() })).filter((j: any) => ["pending_review", "pending_admin_verification", "changes_requested"].includes(String(j.status))).sort((a: any,b: any)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
      return void res.json({ success: true, jobs }) as any;
    }

    if (req.method === "POST" && path.startsWith("/api/hire/admin/jobs/") && path.endsWith("/review")) {
      const { decoded, db } = await requireAdmin(req);
      const parts = path.split("/");
      const jobId = text(parts[5], 120);
      const action = text(req.body?.action, 30).toLowerCase();
      const ref = db.collection("jobs").doc(jobId);
      const snap = await ref.get();
      if (!snap.exists) return void res.status(404).json({ success: false, error: "Job not found." }) as any;
      const job: any = snap.data() || {};
      const now = new Date().toISOString();
      if (action === "approve") {
        const slug = slugify(job.title || "job", jobId);
        const publicUrl = `${SITE_URL}/jobs/${slug}`;
        await ref.set({
          status: "approved", approvalStatus: "approved", approved: true,
          reviewedBy: decoded.uid, reviewedAt: now, approvedAt: now,
          publishedAt: now, datePosted: now.slice(0, 10),
          slug, canonicalUrl: publicUrl, publicUrl,
          googleIndexing: { status: "PENDING", submittedAt: null, lastAttemptAt: null, response: null, error: null },
          updatedAt: now
        }, { merge: true });
        await Promise.all([
          writeEvent(db, job.ownerUid || job.createdBy || job.postedBy || "unknown", "job_approved", { jobId, dedupeKey: `job_approved:${jobId}` }),
          (job.ownerUid || job.createdBy || job.postedBy)
            ? db.collection("notifications").add(notificationDoc(job.ownerUid || job.createdBy || job.postedBy, "Job approved", `Your job “${job.title || job.jobTitle || "job"}” is now live on AIJOBS.`, publicUrl))
            : Promise.resolve()
        ]);

        const seoProblems: string[] = [];
        if (!text(job.title || job.jobTitle, 160)) seoProblems.push("missing title");
        if (!text(job.companyName || job.hiringOrganizationName, 180)) seoProblems.push("missing company");
        if (!text(job.description || job.jobDescription, 12000)) seoProblems.push("missing description");
        const isRemote = normalizeRole(job.workMode) === "remote" || normalizeRole(job.jobLocationType) === "telecommute";
        if (!isRemote && !text(job.location || job.jobLocation || job.city, 180)) seoProblems.push("missing location");
        if (isRemote && !text(job.country || job.countryCode, 80)) seoProblems.push("missing remote-work country");

        let indexing: any = {
          success: false,
          responseCode: 0,
          message: seoProblems.length
            ? `Google Jobs requirements incomplete: ${seoProblems.join(", ")}.`
            : "Google Indexing API request was not completed."
        };
        if (!seoProblems.length) {
          try {
            indexing = await sendGoogleIndexingNotification(
              { id: jobId, title: text(job.title || job.jobTitle, 160), slug, canonicalUrl: publicUrl },
              "URL_UPDATED",
              decoded.email || decoded.uid
            );
          } catch (indexError: any) {
            indexing = { success: false, responseCode: 500, message: indexError?.message || "Google indexing request failed." };
          }
        }
        const indexingStatus = indexing.success
          ? "SUCCESS"
          : (String(indexing.message || "").toLowerCase().includes("credentials missing") ? "SKIPPED_MISSING_CREDENTIALS" : "FAILED");
        await ref.set({
          googlePublishingStatus: indexing.success ? "SUBMITTED" : indexingStatus,
          googleIndexing: {
            status: indexingStatus,
            submittedAt: indexing.success ? new Date().toISOString() : null,
            lastAttemptAt: new Date().toISOString(),
            response: { code: indexing.responseCode, message: indexing.message, logId: indexing.logId || null },
            error: indexing.success ? null : indexing.message
          },
          updatedAt: new Date().toISOString()
        }, { merge: true });
        return void res.json({
          success: true,
          status: "approved",
          publicUrl,
          indexingQueued: false,
          indexing: { status: indexingStatus, success: Boolean(indexing.success), responseCode: indexing.responseCode, message: indexing.message }
        }) as any;
      }
      if (action === "reject") {
        const reason = text(req.body?.reason, 2000);
        if (!reason) return void res.status(400).json({ success: false, error: "Rejection reason is required." }) as any;
        await ref.set({ status: "rejected", approvalStatus: "rejected", approved: false, rejectionReason: reason, reviewedBy: decoded.uid, reviewedAt: now, updatedAt: now }, { merge: true });
        await writeEvent(db, job.ownerUid || job.createdBy || "unknown", "job_rejected", { jobId, dedupeKey: `job_rejected:${jobId}` });
        if (job.ownerUid) await db.collection("notifications").add(notificationDoc(job.ownerUid, "Job rejected", reason, ""));
        return void res.json({ success: true, status: "rejected" }) as any;
      }
      if (action === "request_changes") {
        const message = text(req.body?.message, 2000);
        if (!message) return void res.status(400).json({ success: false, error: "Required changes message is required." }) as any;
        await ref.set({ status: "changes_requested", approvalStatus: "changes_requested", changesRequestedMessage: message, reviewedBy: decoded.uid, reviewedAt: now, updatedAt: now }, { merge: true });
        if (job.ownerUid) await db.collection("notifications").add(notificationDoc(job.ownerUid, "Changes requested", message, ""));
        return void res.json({ success: true, status: "changes_requested" }) as any;
      }
      return void res.status(400).json({ success: false, error: "Invalid review action." }) as any;
    }

    if (req.method === "GET" && path === "/api/hire/admin/analytics") {
      const { db } = await requireAdmin(req);
      const [eventsSnap, usersSnap, jobsSnap] = await Promise.all([
        db.collection("marketingEvents").get(), db.collection("users").get(), db.collection("jobs").get()
      ]);
      const events = eventsSnap.docs.map((d: any) => d.data());
      const users = usersSnap.docs.map((d: any) => d.data()).filter((u: any) => ALLOWED_ROLES.has(normalizeRole(u.role)));
      const jobs = jobsSnap.docs.map((d: any) => d.data());
      const byCampaign: Record<string, any> = {};
      for (const u of users) {
        const a = u.marketingAttribution || {};
        const key = [a.source || "direct", a.medium || "none", a.campaign || "none", a.content || "none"].join(" | ");
        byCampaign[key] ||= { source: a.source || "direct", medium: a.medium || "none", campaign: a.campaign || "none", content: a.content || "none", registrations: 0, jobsSubmitted: 0, jobsApproved: 0 };
        byCampaign[key].registrations++;
      }
      for (const j of jobs) {
        const owner = users.find((u: any) => u.uid === j.ownerUid);
        const a = owner?.marketingAttribution || {};
        const key = [a.source || "direct", a.medium || "none", a.campaign || "none", a.content || "none"].join(" | ");
        byCampaign[key] ||= { source: a.source || "direct", medium: a.medium || "none", campaign: a.campaign || "none", content: a.content || "none", registrations: 0, jobsSubmitted: 0, jobsApproved: 0 };
        byCampaign[key].jobsSubmitted++;
        if (j.status === "approved") byCampaign[key].jobsApproved++;
      }
      return void res.json({
        success: true,
        totals: {
          registrations: users.length,
          employerRegistrations: users.filter((u:any)=>normalizeRole(u.role)==="employer").length,
          recruiterRegistrations: users.filter((u:any)=>normalizeRole(u.role)==="recruiter").length,
          consultancyRegistrations: users.filter((u:any)=>normalizeRole(u.role)==="consultancy").length,
          firstJobsSubmitted: events.filter((e:any)=>e.eventName==="job_submitted").length,
          jobsApproved: jobs.filter((j:any)=>j.status==="approved").length,
          jobsRejected: jobs.filter((j:any)=>j.status==="rejected").length
        },
        byCampaign: Object.values(byCampaign)
      }) as any;
    }

    return void res.status(404).json({ success: false, error: "Hiring funnel endpoint not found." }) as any;
  } catch (error: any) {
    const status = Number(error?.status || 500);
    console.error("[HiringFunnel]", path, error?.message || error);
    res.status(status).json({ success: false, error: error?.message || "Hiring workflow failed." });
    return true;
  }
}
