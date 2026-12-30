import type { Request, Response } from "express";
import { getFirestoreDb } from "./firestoreHelper.js";

const norm = (v: unknown) => String(v || "").trim().toLowerCase();
const okKyc = (v: unknown) => ["approved","verified","kyc_approved","active"].includes(norm(v));
const okAgreement = (v: unknown) => ["accepted","signed","payment_completed","completed"].includes(norm(v));
const okPayment = (v: unknown) => ["paid","success","verified"].includes(norm(v));

function latestFor(rows: any[], uid: string) {
  return rows
    .filter(r => [r.userId, r.uid, r.ownerUid, r.recruiterId, r.consultancyId].includes(uid))
    .sort((a,b) => {
      const ta = new Date(a.updatedAt || a.reviewedAt || a.paidAt || a.createdAt || a.submittedAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.reviewedAt || b.paidAt || b.createdAt || b.submittedAt || 0).getTime();
      return tb - ta;
    })[0];
}

async function allRows(db: any, name: string) {
  const snap = await db.collection(name).get();
  return snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
}

export async function handleAdminOnboardingApprovalRoute(req: Request, res: Response): Promise<boolean> {
  const path = String(req.url || "").split("?")[0].replace(/\/+$/, "") || "/";
  if (!["/api/admin/onboarding-list","/api/admin/approve-account"].includes(path)) return false;

  const db = getFirestoreDb();

  try {
    if (path === "/api/admin/onboarding-list" && req.method === "GET") {
      const [users, verifications, kycProfiles, agreements, payments, paymentOrders, subscriptions] = await Promise.all([
        allRows(db,"users"), allRows(db,"verification_requests"), allRows(db,"kyc_profiles"),
        allRows(db,"agreements"), allRows(db,"payments"), allRows(db,"payment_orders"), allRows(db,"subscriptions")
      ]);

      const statusQ = norm((req.query as any)?.status || "all");
      const roleQ = norm((req.query as any)?.role || "all");
      const searchQ = norm((req.query as any)?.search || "");

      const out = users.map((u:any) => {
        const uid = u.uid || u.id;
        const vr = latestFor(verifications, uid);
        const kp = kycProfiles.find((x:any) => (x.userId || x.id) === uid);
        const ag = latestFor(agreements, uid);
        const p = latestFor(payments, uid);
        const po = latestFor(paymentOrders, uid);
        const sub = subscriptions.find((x:any) => [x.userId,x.uid,x.id].includes(uid) || x.id === `sub_${uid}`);

        const kycStatus = [vr?.kycStatus, vr?.verificationStatus, kp?.kycStatus, u.kycStatus, u.verificationStatus].find(okKyc)
          || vr?.kycStatus || vr?.verificationStatus || kp?.kycStatus || u.kycStatus || u.verificationStatus || "kyc_pending";
        const agreementStatus = [ag?.status, u.agreementStatus].find(okAgreement)
          || ag?.status || u.agreementStatus || "pending";
        const paymentStatus = [po?.status, p?.status, u.paymentStatus, sub?.paymentStatus].find(okPayment)
          || po?.status || p?.status || u.paymentStatus || sub?.paymentStatus || "pending";

        const accountStatus = u.accountStatus || (u.isApproved ? "active" : "registered");
        return {
          uid, email:u.email || "", displayName:u.displayName || u.name || u.companyName || "Unnamed User",
          companyName:u.companyName || "", phone:u.phoneNumber || u.phone || "", role:u.role || "recruiter",
          registrationDate:u.createdAt || "", accountStatus, kycStatus, agreementStatus, paymentStatus,
          verificationRequestId: vr?.requestId || vr?.id || "", agreementId: ag?.agreementId || ag?.id || "",
          paymentOrderId: po?.orderId || po?.id || "", subscriptionStatus: sub?.status || u.subscriptionStatus || "inactive",
          isApproved:!!u.isApproved, isActive:u.isActive !== false, riskLevel:vr?.riskLevel || "LOW RISK",
          riskFlags:vr?.riskFlags || [], lastActivityAt:u.updatedAt || vr?.reviewedAt || vr?.submittedAt || u.createdAt || "",
          kycReminderCount:u.kycReminderCount || 0
        };
      }).filter((u:any) => {
        if (roleQ !== "all" && norm(u.role) !== roleQ) return false;
        if (statusQ !== "all" && norm(u.accountStatus) !== statusQ && norm(u.kycStatus) !== statusQ) return false;
        if (searchQ) {
          const h = [u.uid,u.email,u.displayName,u.companyName,u.phone].join(" ").toLowerCase();
          if (!h.includes(searchQ)) return false;
        }
        return true;
      });

      return res.json({ success:true, totalCount:out.length, users:out }), true;
    }

    if (path === "/api/admin/approve-account" && req.method === "POST") {
      const body:any = req.body || {};
      const uid = String(body.targetUserId || "").trim();
      if (!uid) { res.status(400).json({success:false,error:"targetUserId is required."}); return true; }

      const [userSnap, verifications, kycProfiles, agreements, payments, paymentOrders, subscriptions] = await Promise.all([
        db.collection("users").doc(uid).get(), allRows(db,"verification_requests"), allRows(db,"kyc_profiles"),
        allRows(db,"agreements"), allRows(db,"payments"), allRows(db,"payment_orders"), allRows(db,"subscriptions")
      ]);
      if (!userSnap.exists) { res.status(404).json({success:false,error:"User profile not found."}); return true; }

      const user:any = userSnap.data() || {};
      const vr = latestFor(verifications,uid);
      const kp = kycProfiles.find((x:any)=>(x.userId || x.id)===uid);
      const ag = latestFor(agreements,uid);
      const p = latestFor(payments,uid);
      const po = latestFor(paymentOrders,uid);
      const sub = subscriptions.find((x:any)=>[x.userId,x.uid,x.id].includes(uid) || x.id===`sub_${uid}`);

      const kycOk = [user.kycStatus,user.verificationStatus,vr?.kycStatus,vr?.verificationStatus,kp?.kycStatus].some(okKyc);
      const agmtOk = [user.agreementStatus,ag?.status].some(okAgreement) || Boolean(ag?.acceptedAt || ag?.signedAt);
      const payOk = [user.paymentStatus,p?.status,po?.status,sub?.paymentStatus].some(okPayment) || norm(sub?.status)==="active";
      const manualOverride = body.manualOverride === true;
      const overrideReason = String(body.adminNotes || body.overrideReason || "").trim();
      const adminUid = String(body.adminUid || body.reqAdminUid || "").trim();
      if (manualOverride && (!adminUid || overrideReason.length < 10)) {
        res.status(400).json({ success:false, error:"MANUAL_OVERRIDE_REASON_REQUIRED", message:"A verified admin session and a reason of at least 10 characters are required for manual activation." });
        return true;
      }

      if ((!kycOk || !agmtOk || !payOk) && !manualOverride) {
        res.status(400).json({
          success:false,
          error:"PREREQUISITES_MISSING",
          message:`Cannot activate account. Prerequisites missing: KYC Approved=${kycOk}, Agreement Signed=${agmtOk}, Payment Verified=${payOk}.`,
          prerequisites:{kycApproved:kycOk,agreementSigned:agmtOk,paymentVerified:payOk},
          resolvedStatus:{
            kyc:vr?.kycStatus || vr?.verificationStatus || kp?.kycStatus || user.kycStatus || user.verificationStatus || "pending",
            agreement:ag?.status || user.agreementStatus || "pending",
            payment:po?.status || p?.status || user.paymentStatus || sub?.paymentStatus || "pending"
          }
        });
        return true;
      }

      const now = new Date().toISOString();
      const reviewedBy = body.reviewedBy || "Super Admin";
      const missingStages = [
        !kycOk ? "kyc" : "",
        !agmtOk ? "agreement" : "",
        !payOk ? "payment" : ""
      ].filter(Boolean);
      const updates = {
        accountStatus:"active", status:"active", isActive:true, isApproved:true,
        kycStatus: kycOk ? "verified" : "admin_approved_override",
        agreementStatus: agmtOk ? "accepted" : "admin_waived",
        paymentStatus: payOk ? "paid" : "admin_verified_override",
        subscriptionStatus: sub?.status || "active",
        manualApprovalOverride: manualOverride && missingStages.length > 0,
        manualApprovalStages: manualOverride ? missingStages : [],
        manualApprovalReason: manualOverride ? overrideReason : "",
        manualApprovalAt: manualOverride ? now : null,
        manualApprovalBy: manualOverride ? adminUid : "",
        approvedAt:now, approvedBy:reviewedBy, adminNotes:body.adminNotes || "", updatedAt:now
      };
      const batch = db.batch();
      if (manualOverride && !agmtOk) {
        const agreementId = ag?.id || `admin_waived_${uid}`;
        batch.set(db.collection("agreements").doc(agreementId), {
          id: agreementId, agreementId, userId: uid, userEmail: user.email || "",
          status: "admin_waived", adminWaived: true, waiverReason: overrideReason,
          waivedBy: adminUid, waivedAt: now, createdAt: ag?.createdAt || now, updatedAt: now,
          planSummary: ag?.planSummary || { planName: "AIJOBS Database Access Plan", validityDays: 30 }
        }, { merge:true });
      }
      if (manualOverride && !payOk) {
        const paymentId = `admin_verified_${uid}_${Date.now()}`;
        batch.set(db.collection("payments").doc(paymentId), {
          paymentId, userId: uid, status: "verified", paymentStatus: "verified",
          source: "admin_manual_override", manuallyVerified: true,
          verifiedBy: adminUid, reviewedBy, reason: overrideReason,
          amount: Number(user.paymentAmount || user.amountDue || 0),
          currency: user.paymentCurrency || "INR", createdAt: now, verifiedAt: now
        }, { merge:true });
      }
      batch.set(db.collection("users").doc(uid), updates, {merge:true});
      if (norm(user.role)==="recruiter") {
        batch.set(db.collection("recruiters").doc(uid), updates, {merge:true});
        batch.set(db.collection("recruiter_profiles").doc(uid), updates, {merge:true});
      }
      if (norm(user.role)==="employer") batch.set(db.collection("employers").doc(uid), updates, {merge:true});
      if (["consultancy","agency"].includes(norm(user.role))) batch.set(db.collection("consultancies").doc(uid), updates, {merge:true});
      batch.set(db.collection("onboarding_timelines").doc(`tl_${uid}_${Date.now()}`), {
        userId:uid, stage:"ACCOUNT_ACTIVATED", title:"Account Activated & Granted Workspace Access",
        description: manualOverride && missingStages.length
          ? `Final clearance granted by ${reviewedBy} using a documented manual override for: ${missingStages.join(", ")}. Reason: ${overrideReason}`
          : `Final clearance granted by ${reviewedBy}. KYC, agreement and payment verified from canonical records.`,
        timestamp:now, actor:reviewedBy, actorUid: adminUid || "",
        manualOverride: manualOverride && missingStages.length > 0,
        overrideStages: manualOverride ? missingStages : [],
        overrideReason: manualOverride ? overrideReason : ""
      });
      if (manualOverride && missingStages.length) {
        batch.set(db.collection("audit_logs").doc(`manual_approval_${uid}_${Date.now()}`), {
          action:"ADMIN_MANUAL_APPROVAL_OVERRIDE", targetUserId:uid,
          performedBy:adminUid, reviewedBy, stages:missingStages,
          reason:overrideReason, timestamp:now, source:"admin_onboarding_control_center"
        });
      }
      await batch.commit();

      res.json({
        success:true,
        message: manualOverride && missingStages.length
          ? `Account activated with documented admin override for: ${missingStages.join(", ")}.`
          : "Account approved and full workspace privileges activated.",
        accountStatus:"active",
        manualOverride: manualOverride && missingStages.length > 0,
        overriddenStages: manualOverride ? missingStages : []
      });
      return true;
    }

    res.status(405).json({success:false,error:"METHOD_NOT_ALLOWED"});
    return true;
  } catch (e:any) {
    console.error("[AdminOnboardingApprovalRoute]", e?.message || e);
    res.status(500).json({success:false,error:"ONBOARDING_APPROVAL_FAILED",message:e?.message || "Onboarding approval failed."});
    return true;
  }
}
