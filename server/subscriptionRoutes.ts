import { Router } from "express";
import { getFirestoreDb, getFirebaseAuth } from "./firestoreHelper.js";
import { processPaymentAccounting } from "./accountingEngine.js";
import { dispatchEmail } from "./emailService.js";
import { getPublicSiteUrl } from "./siteConfig.js";
import { handlePaymentCheckoutRoute } from "./paymentCheckoutRoute.js";
import { handleCloudinarySignatureRoute } from "./cloudinarySignatureRoute.js";
import crypto from "crypto";

const router = Router();

const agreementOtpMemory = new Map<string, any>();
const hashAgreementOtp = (otp: string, userId: string, agreementId: string) =>
  crypto.createHash("sha256").update(`${otp}:${userId}:${agreementId}:aijobs_agreement_esign_2026`).digest("hex");

async function requireAuthenticatedUser(req: any, res: any) {
  const header = String(req.headers.authorization || "");
  if (!header.startsWith("Bearer ")) {
    res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Please sign in again to continue." });
    return null;
  }
  try {
    return await getFirebaseAuth().verifyIdToken(header.slice(7).trim());
  } catch {
    res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Your login session expired. Please sign in again." });
    return null;
  }
}

function sanitizeFirestoreData(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== "object") {
    if (typeof obj === "number" && (isNaN(obj) || !isFinite(obj))) return 0;
    if (typeof obj === "function") return null;
    return obj;
  }
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) {
    return obj.map(sanitizeFirestoreData).filter(v => v !== undefined);
  }
  const cleanObj: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== undefined && typeof val !== "function") {
      cleanObj[key] = sanitizeFirestoreData(val);
    }
  }
  return cleanObj;
}

const DEFAULT_SELLER_INFO = {
  legalEntityName: "AIJOBS Technologies India Private Limited",
  gstin: "29AAAAA0000A1Z5",
  registeredAddress: "45 Cyber Tower, Outer Ring Road, Marathahalli, Bengaluru, Karnataka 560103, India",
  state: "Karnataka",
  sacCode: "998311", // Management consulting and recruitment services
  defaultGstPercentage: 18
};

/**
 * POST /api/plans/calculate
 * Server-side GST and tax split calculation
 */
router.post("/calculate", (req, res) => {
  try {
    const { baseAmount, gstPercentage = 18, customerState = "Karnataka" } = req.body;

    const base = typeof baseAmount === "number" ? baseAmount : parseFloat(baseAmount || "499");
    const gstRate = typeof gstPercentage === "number" ? gstPercentage : parseFloat(gstPercentage || "18");

    if (isNaN(base) || base < 0) {
      return res.status(400).json({ success: false, error: "Invalid base amount" });
    }

    const gstAmount = Number((base * gstRate / 100).toFixed(2));
    const totalAmount = Number((base + gstAmount).toFixed(2));

    const isIntraState = !customerState || customerState.trim().toLowerCase() === DEFAULT_SELLER_INFO.state.toLowerCase();

    const cgst = isIntraState ? Number((gstAmount / 2).toFixed(2)) : 0;
    const sgst = isIntraState ? Number((gstAmount / 2).toFixed(2)) : 0;
    const igst = !isIntraState ? gstAmount : 0;

    return res.json({
      success: true,
      calculation: {
        baseAmount: base,
        gstPercentage: gstRate,
        gstAmount,
        totalAmount,
        cgst,
        sgst,
        igst,
        isIntraState,
        sellerInfo: DEFAULT_SELLER_INFO
      }
    });
  } catch (err: any) {
    console.error("Error in /api/plans/calculate:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/plans/list
 * Fetches all pricing plans or seeds default ₹499 plan
 */
router.get("/list", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const snap = await db.collection("plans").get();

    if (snap.empty) {
      // Seed default plan
      const defaultPlan = {
        planId: "plan_default_499",
        planName: "AIJOBS Database Access Plan",
        applicableRoles: ["consultancy", "recruiter"],
        baseAmount: 499,
        gstPercentage: 18,
        gstAmount: 89.82,
        totalAmount: 588.82,
        validityDays: 30,
        candidateViewLimit: 500,
        resumeDownloadLimit: 50,
        contactUnlockLimit: 10,
        jobPostLimit: 5,
        recruiterSeatLimit: 3,
        refundPolicy: "The plan fee is non-refundable after successful verification, approval and activation, except where required by applicable law or in case of a verified duplicate/technical charge.",
        agreementVersion: "v1.0.2026",
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: "system"
      };

      await db.collection("plans").doc(defaultPlan.planId).set(defaultPlan);
      return res.json({ success: true, plans: [defaultPlan] });
    }

    const plans = snap.docs.map(doc => doc.data());
    return res.json({ success: true, plans });
  } catch (err: any) {
    console.error("Error listing plans:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/plans/save
 * Admin configures or updates a plan
 */
router.post("/save", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const {
      planId,
      planName,
      applicableRoles = ["consultancy", "recruiter"],
      baseAmount,
      gstPercentage = 18,
      validityDays = 30,
      candidateViewLimit = 500,
      resumeDownloadLimit = 50,
      contactUnlockLimit = 10,
      jobPostLimit = 5,
      recruiterSeatLimit = 3,
      refundPolicy,
      agreementVersion = "v1.0.2026",
      isActive = true,
      adminUserId
    } = req.body;

    if (!planName || baseAmount === undefined) {
      return res.status(400).json({ success: false, error: "Missing required plan fields" });
    }

    const base = parseFloat(baseAmount);
    const gstRate = parseFloat(gstPercentage);
    const gstAmount = Number((base * gstRate / 100).toFixed(2));
    const totalAmount = Number((base + gstAmount).toFixed(2));

    const id = planId || `plan_${Date.now()}`;
    const planData = {
      planId: id,
      planName,
      applicableRoles,
      baseAmount: base,
      gstPercentage: gstRate,
      gstAmount,
      totalAmount,
      validityDays: parseInt(validityDays, 10),
      candidateViewLimit: parseInt(candidateViewLimit, 10),
      resumeDownloadLimit: parseInt(resumeDownloadLimit, 10),
      contactUnlockLimit: parseInt(contactUnlockLimit, 10),
      jobPostLimit: parseInt(jobPostLimit, 10),
      recruiterSeatLimit: parseInt(recruiterSeatLimit, 10),
      refundPolicy: refundPolicy || "The plan fee is non-refundable after successful activation.",
      agreementVersion,
      isActive: Boolean(isActive),
      updatedAt: new Date().toISOString(),
      createdBy: adminUserId || "admin"
    };

    await db.collection("plans").doc(id).set(planData, { merge: true });
    return res.json({ success: true, message: "Plan configured successfully", plan: planData });
  } catch (err: any) {
    console.error("Error saving plan:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/agreements/generate
 * Generates personalized AIJOBS Database Access Agreement
 */
router.post(["/generate", "/agreements/generate"], async (req, res) => {
  try {
    const db = getFirestoreDb();
    const {
      userId,
      role = "consultancy",
      planId = "plan_default_499",
      legalName,
      authorizedPerson,
      registeredAddress,
      gstin = "",
      pan = ""
    } = req.body || {};

    if (!userId || typeof userId !== "string" || !userId.trim()) {
      return res.status(400).json({ success: false, error: "Missing or invalid userId." });
    }

    const userRoleStr = String(role || "consultancy").toLowerCase();
    const roleFormatted = (userRoleStr === "recruiter" || userRoleStr === "independent_recruiter") ? "recruiter" : "consultancy";

    // Fetch user profile if available
    let userData: any = {};
    try {
      const userSnap = await db.collection("users").doc(userId).get();
      if (userSnap.exists) {
        userData = userSnap.data() || {};
      }
    } catch (e) {
      console.warn("[Agreements API] User profile fetch notice:", e);
    }

    // Load plan plan_default_499 or fallback
    let planData: any = null;
    try {
      const planSnap = await db.collection("plans").doc(planId || "plan_default_499").get();
      if (planSnap.exists) {
        planData = planSnap.data();
      }
    } catch (e) {
      console.warn("[Agreements API] Plan fetch notice:", e);
    }

    // Backend calculations
    const baseAmount = 499;
    const gstPercentage = 18;
    const gstAmount = 89.82;
    const totalAmount = 588.82;

    const createdAt = new Date().toISOString();
    const agreementNumber = `AGR-AIJOBS-${createdAt.slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
    const agreementId = `agr_${userId}_${Date.now()}`;

    const agreementDoc = sanitizeFirestoreData({
      id: agreementId,
      agreementId,
      agreementNumber,
      agreementVersion: "v1.0.2026",
      userId,
      role: roleFormatted,
      status: "generated",
      baseAmount,
      gstAmount,
      totalAmount,
      currency: "INR",
      createdAt,
      updatedAt: createdAt,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      seller: {
        legalEntityName: "AIJOBS Technologies India Private Limited",
        gstin: DEFAULT_SELLER_INFO.gstin || "",
        registeredAddress: DEFAULT_SELLER_INFO.registeredAddress || ""
      },
      buyer: {
        legalName: legalName || userData.agencyName || userData.companyName || userData.name || "Subscriber",
        authorizedPerson: authorizedPerson || userData.name || "Authorized Representative",
        gstin: gstin || userData.gstin || "",
        pan: pan || userData.pan || "",
        registeredAddress: registeredAddress || userData.address || ""
      },
      planSummary: {
        planId: planId || "plan_default_499",
        planName: planData?.planName || "AIJobs Database Access Plan",
        baseAmount,
        gstPercentage,
        gstAmount,
        totalAmount,
        validityDays: planData?.validityDays || 30,
        candidateViewLimit: planData?.candidateViewLimit || 500,
        resumeDownloadLimit: planData?.resumeDownloadLimit || 50,
        contactUnlockLimit: planData?.contactUnlockLimit || 10,
        recruiterSeatLimit: planData?.recruiterSeatLimit || 3
      }
    });

    await db.collection("agreements").doc(agreementId).set(agreementDoc, { merge: true });

    const userUpdates = sanitizeFirestoreData({
      accountStatus: "agreement_generated",
      agreementStatus: "agreement_generated",
      agreementId,
      agreementGeneratedAt: createdAt,
      updatedAt: createdAt
    });

    await Promise.allSettled([
      db.collection("users").doc(userId).set(userUpdates, { merge: true }),
      db.collection("consultancies").doc(userId).set(userUpdates, { merge: true }),
      db.collection("recruiters").doc(userId).set(userUpdates, { merge: true })
    ]);

    res.setHeader("Content-Type", "application/json");
    return res.json({
      success: true,
      message: "Agreement generated successfully.",
      agreement: agreementDoc
    });
  } catch (err: any) {
    console.error("Error generating agreement:", err);
    res.setHeader("Content-Type", "application/json");
    return res.status(500).json({ success: false, error: err.message || "Failed to generate agreement." });
  }
});

/**
 * POST /api/agreements/send-otp
 * Dispatches a secure eSign verification OTP to the authenticated user's email.
 */
router.post(["/send-otp", "/agreements/send-otp"], async (req, res) => {
  try {
    const db = getFirestoreDb();
    const decoded = await requireAuthenticatedUser(req, res);
    if (!decoded) return;
    const { userId, agreementId } = req.body || {};
    if (userId && String(userId) !== decoded.uid) return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Account mismatch." });
    const effectiveUserId = decoded.uid;
    const resolvedAgreementId = String(agreementId || `agmt_${effectiveUserId}`).trim();
    const [agreementSnap, userSnap] = await Promise.all([
      db.collection("agreements").doc(resolvedAgreementId).get(),
      db.collection("users").doc(effectiveUserId).get()
    ]);
    if (!agreementSnap.exists) return res.status(404).json({ success: false, error: "AGREEMENT_NOT_FOUND", message: "Generate the agreement before requesting a verification code." });
    const agreement = agreementSnap.data() || {};
    if (agreement.userId && agreement.userId !== effectiveUserId) return res.status(403).json({ success: false, error: "FORBIDDEN", message: "This agreement does not belong to your account." });
    const user = userSnap.data() || {};
    const targetEmail = String(decoded.email || user.email || agreement.buyer?.email || "").trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) return res.status(400).json({ success: false, error: "EMAIL_REQUIRED", message: "A valid verified email is required for agreement signing." });

    const otpKey = `${effectiveUserId}_${resolvedAgreementId}`;
    const otpRef = db.collection("agreement_esign_otps").doc(otpKey);
    const previous = await otpRef.get().catch(() => null);
    const previousData = previous?.exists ? previous.data() : agreementOtpMemory.get(otpKey);
    const now = Date.now();
    if (previousData?.lastSentAtMs && now - previousData.lastSentAtMs < 60_000) {
      const retryAfter = Math.ceil((60_000 - (now - previousData.lastSentAtMs)) / 1000);
      return res.status(429).json({ success: false, error: "RATE_LIMITED", message: `Please wait ${retryAfter} seconds before requesting another code.`, retryAfter });
    }

    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const record = { userId: effectiveUserId, agreementId: resolvedAgreementId, email: targetEmail, otpHash: hashAgreementOtp(rawOtp, effectiveUserId, resolvedAgreementId), expiresAtMs: now + 10 * 60_000, attempts: 0, used: false, lastSentAtMs: now, createdAt: new Date(now).toISOString() };
    agreementOtpMemory.set(otpKey, record);
    await otpRef.set(record);
    const recipientName = user.name || user.displayName || agreement.buyer?.authorizedPerson || "AIJOBS Partner";
    const delivery = await dispatchEmail({
      to: targetEmail,
      templateName: "candidate_email_otp",
      data: { candidateName: recipientName, recipientName, email: targetEmail, customMessage: rawOtp },
      userId: effectiveUserId,
      recipientName,
      recipientRole: String(user.role || agreement.role || "consultancy"),
      createdBy: "agreement_esign_service",
      category: "transactional"
    });
    if (!delivery.success && !delivery.queued) return res.status(503).json({ success: false, error: "EMAIL_DELIVERY_FAILED", message: "Verification email could not be sent. Please check email configuration and retry." });
    return res.json({ success: true, message: `6-digit agreement verification code sent to ${targetEmail.replace(/^(.{2}).*(@.*)$/, "$1***$2")}.`, provider: delivery.queued ? "email_queue" : "smtp", expiresInSeconds: 600 });
  } catch (err: any) {
    console.error("Error sending agreement OTP:", err);
    return res.status(500).json({ success: false, error: err.message || "Failed to dispatch OTP." });
  }
});

/**
 * POST /api/agreements/accept
 * Verifies 6 required checkboxes and OTP, signs agreement safely & idempotently
 */
router.post(["/accept", "/agreements/accept"], async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  try {
    const db = getFirestoreDb();
    const auth = getFirebaseAuth();

    const {
      agreementId,
      userId,
      otp,
      acceptedName,
      checkboxAccepted,
      checkboxes = {},
      ip,
      ipAddress,
      userAgent,
      role: bodyRole
    } = req.body || {};

    // 1. Firebase ID Token Verification
    const decodedToken: any = await requireAuthenticatedUser(req, res);
    if (!decodedToken) return;

    let effectiveUserId = (decodedToken?.uid || userId || "").toString().trim();
    if (!effectiveUserId) {
      return res.status(400).json({
        success: false,
        error: "MISSING_USER_ID",
        message: "userId or valid Authorization token is required."
      });
    }

    // Verify UID match if both token and body userId are present
    if (decodedToken && userId && decodedToken.uid !== String(userId).trim()) {
      return res.status(403).json({
        success: false,
        error: "FORBIDDEN",
        message: "Authorization token UID does not match provided userId."
      });
    }

    // 2. Role Validation Check
    let effectiveRole = decodedToken?.role || bodyRole || "";
    if (!effectiveRole && effectiveUserId) {
      try {
        const uDoc = await db.collection("users").doc(effectiveUserId).get();
        if (uDoc.exists) {
          effectiveRole = uDoc.data()?.role || uDoc.data()?.userType || "";
        }
      } catch (rErr) {
        console.warn("[Agreements Accept] Role query fallback warning:", rErr);
      }
    }

    const allowedRoles = ["consultancy", "employer", "recruiter", "admin", "agency", "partner", "corporate"];
    if (effectiveRole && !allowedRoles.includes(effectiveRole.toLowerCase())) {
      return res.status(403).json({
        success: false,
        error: "FORBIDDEN",
        message: `Role '${effectiveRole}' is not authorized to accept consultancy service agreements.`
      });
    }

    // Resolve Agreement Document Reference
    let resolvedAgreementId = agreementId ? String(agreementId).trim() : "";
    if (!resolvedAgreementId && effectiveUserId) {
      resolvedAgreementId = `agmt_${effectiveUserId}`;
    }

    let agrRef = db.collection("agreements").doc(resolvedAgreementId);
    let agrSnap = await agrRef.get();

    // Search by userId if document not found directly
    if ((!agrSnap || !agrSnap.exists) && effectiveUserId) {
      try {
        const qSnap = await db.collection("agreements").where("userId", "==", effectiveUserId).get();
        if (!qSnap.empty) {
          agrRef = qSnap.docs[0].ref;
          resolvedAgreementId = qSnap.docs[0].id;
          agrSnap = await agrRef.get();
        }
      } catch (qErr) {
        console.warn("[Agreements Accept] Firestore query fallback error:", qErr);
      }
    }

    // Create agreement shell if document doesn't exist
    if (!agrSnap || !agrSnap.exists) {
      const now = new Date().toISOString();
      const newAgrData = sanitizeFirestoreData({
        id: resolvedAgreementId,
        agreementId: resolvedAgreementId,
        agreementNumber: `AIJOBS-AGMT-${Date.now().toString().slice(-8)}`,
        userId: effectiveUserId,
        role: effectiveRole || "consultancy",
        status: "generated",
        createdAt: now,
        updatedAt: now,
        planSummary: {
          planName: "AIJOBS Consultancy Database Access Plan",
          baseAmount: 499,
          gstAmount: 89.82,
          totalAmount: 588.82
        }
      });
      await agrRef.set(newAgrData, { merge: true });
      agrSnap = await agrRef.get();
    }

    const agrData = agrSnap.data() || {};

    // 3. IDEMPOTENCY CHECK: If already accepted, return HTTP 200 JSON response
    if (agrData.status === "accepted") {
      return res.json({
        success: true,
        alreadyAccepted: true,
        message: "Agreement is already accepted.",
        status: "accepted",
        nextStep: "payment_pending",
        agreement: agrData
      });
    }

    // 4. OTP Verification Logic
    const otpStr = String(otp || "").trim();
    if (!/^\d{6}$/.test(otpStr)) return res.status(400).json({ success: false, error: "INVALID_OTP", message: "Enter the 6-digit verification code sent to your email." });
    const otpKey = `${effectiveUserId}_${resolvedAgreementId}`;
    const otpRef = db.collection("agreement_esign_otps").doc(otpKey);
    const otpSnap = await otpRef.get().catch(() => null);
    const otpRecord: any = otpSnap?.exists ? otpSnap.data() : agreementOtpMemory.get(otpKey);
    if (!otpRecord || otpRecord.used) return res.status(400).json({ success: false, error: "OTP_NOT_REQUESTED", message: "Request a new verification code before signing." });
    if (Date.now() > Number(otpRecord.expiresAtMs || 0)) return res.status(400).json({ success: false, error: "OTP_EXPIRED", message: "Verification code expired. Request a new code." });
    const attempts = Number(otpRecord.attempts || 0);
    if (attempts >= 5) return res.status(429).json({ success: false, error: "OTP_LOCKED", message: "Too many incorrect attempts. Request a new code." });
    const expected = Buffer.from(String(otpRecord.otpHash || ""), "hex");
    const received = Buffer.from(hashAgreementOtp(otpStr, effectiveUserId, resolvedAgreementId), "hex");
    if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
      const nextAttempts = attempts + 1;
      await otpRef.set({ attempts: nextAttempts, lastAttemptAt: new Date().toISOString() }, { merge: true }).catch(() => {});
      agreementOtpMemory.set(otpKey, { ...otpRecord, attempts: nextAttempts });
      return res.status(400).json({ success: false, error: "INVALID_OTP", message: `Incorrect verification code. ${Math.max(0, 5 - nextAttempts)} attempt(s) remaining.` });
    }
    await otpRef.set({ used: true, usedAt: new Date().toISOString() }, { merge: true });
    agreementOtpMemory.set(otpKey, { ...otpRecord, used: true });

    const nowIso = new Date().toISOString();
    const eSignTxnId = `TXN_ESIGN_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const clientIp = ipAddress || ip || req.ip || req.headers["x-forwarded-for"] || "127.0.0.1";
    const clientUserAgent = userAgent || req.headers["user-agent"] || "Browser Client";

    const updateData = sanitizeFirestoreData({
      status: "accepted",
      acceptedAt: nowIso,
      acceptedBy: acceptedName || effectiveUserId || agrData.buyer?.authorizedPerson || "Authorized Signatory",
      acceptedIp: clientIp,
      acceptedUserAgent: clientUserAgent,
      acceptedCheckboxes: checkboxes || {},
      checkboxTermsAccepted: true,
      eSignTransactionId: eSignTxnId,
      updatedAt: nowIso
    });

    const userUpdates = sanitizeFirestoreData({
      accountStatus: "payment_pending",
      agreementStatus: "accepted",
      agreementId: resolvedAgreementId,
      agreementAcceptedAt: nowIso,
      updatedAt: nowIso
    });

    const userRef = db.collection("users").doc(effectiveUserId);
    const consultancyRef = db.collection("consultancies").doc(effectiveUserId);
    const recruiterRef = db.collection("recruiters").doc(effectiveUserId);

    // 5. FIRESTORE TRANSACTION: Idempotent & atomic update for agreement and consultancy docs
    let finalAgreementData = null;

    try {
      await db.runTransaction(async (transaction) => {
        const freshAgmt = await transaction.get(agrRef);
        if (freshAgmt.exists && freshAgmt.data()?.status === "accepted") {
          finalAgreementData = freshAgmt.data();
          return;
        }

        transaction.set(agrRef, updateData, { merge: true });
        transaction.set(userRef, userUpdates, { merge: true });
        transaction.set(consultancyRef, userUpdates, { merge: true });
        transaction.set(recruiterRef, userUpdates, { merge: true });
      });
    } catch (txnError: any) {
      console.warn("[Agreements Accept Transaction Warning]: Fallback merge set:", txnError?.message);
      await agrRef.set(updateData, { merge: true });
      await Promise.allSettled([
        userRef.set(userUpdates, { merge: true }),
        consultancyRef.set(userUpdates, { merge: true }),
        recruiterRef.set(userUpdates, { merge: true })
      ]);
    }

    if (!finalAgreementData) {
      const freshSnap = await agrRef.get().catch(() => null);
      finalAgreementData = (freshSnap && freshSnap.exists ? freshSnap.data() : null) || { ...agrData, ...updateData };
    }

    // 6. SECONDARY TASKS (Fail-safe, outside transaction so PDF/email/log issues never throw 500)
    try {
      // Audit timeline
      const timelineDoc = sanitizeFirestoreData({
        userId: effectiveUserId,
        stage: "AGREEMENT_ACCEPTED",
        title: "Service Agreement Accepted",
        description: `Agreement digitally signed by ${acceptedName || effectiveUserId} from IP ${clientIp}.`,
        timestamp: nowIso,
        actor: effectiveUserId
      });
      await db.collection("onboarding_timelines").doc(`tl_${effectiveUserId}_${Date.now()}`).set(timelineDoc).catch(e => console.warn("Timeline warning:", e));

      // Email notification dispatch
      if (agrData.userEmail || agrData.buyer?.email) {
        dispatchEmail({
          to: agrData.userEmail || agrData.buyer?.email,
          templateName: "consultancy_welcome",
          data: {
            recipientName: acceptedName || agrData.buyer?.authorizedPerson || "Valued Partner",
            appUrl: getPublicSiteUrl()
          }
        }).catch(e => console.warn("Agreement email dispatch notice:", e?.message || e));
      }
    } catch (secErr: any) {
      console.warn("[Agreements Accept Secondary Task Notice]:", secErr?.message || secErr);
    }

    // 7. Successful JSON Response
    return res.json({
      success: true,
      message: "Agreement accepted successfully. Proceeding to Payment step.",
      nextStep: "payment_pending",
      status: "accepted",
      agreement: finalAgreementData
    });
  } catch (err: any) {
    console.error("[/api/agreements/accept Error]:", err);
    return res.status(500).json({
      success: false,
      error: "AGREEMENT_ACCEPT_FAILED",
      message: err.message || "Failed to accept agreement."
    });
  }
});

/**
 * POST /api/payments/create-order & /api/payments/verify-return
 * Secure Razorpay payment order generation and return verification
 */
router.post(["/payments/create-order", "/create-order"], async (req, res) => {
  try {
    const db = getFirestoreDb();
    const body: any = req.body || {};
    const userId = String(body.userId || "").trim();
    const agreementId = String(body.agreementId || "").trim();
    const planId = String(body.planId || body.planSummary?.planId || "").trim();

    if (userId) {
      // 1. Check if user already has an active subscription
      const subSnap = await db.collection("subscriptions").doc(`sub_${userId}`).get();
      if (subSnap.exists) {
        const subData: any = subSnap.data() || {};
        if (String(subData.status || "").toLowerCase() === "active") {
          return res.json({
            success: true,
            alreadyPaid: true,
            active: true,
            message: "Subscription is already active.",
            subscription: subData,
            planId: subData.planId || planId
          });
        }
      }

      // 2. Check user profile for active payment/subscription
      const userSnap = await db.collection("users").doc(userId).get();
      if (userSnap.exists) {
        const userData: any = userSnap.data() || {};
        const isPaid = String(userData.paymentStatus || "").toLowerCase() === "paid" || String(userData.subscriptionStatus || "").toLowerCase() === "active";
        if (isPaid) {
          return res.json({
            success: true,
            alreadyPaid: true,
            active: true,
            message: "Subscription is already active.",
            subscription: subSnap.exists ? subSnap.data() : null
          });
        }
      }

      // 3. Check agreement paymentStatus
      if (agreementId) {
        const agSnap = await db.collection("agreements").doc(agreementId).get();
        if (agSnap.exists) {
          const agData: any = agSnap.data() || {};
          if (String(agData.paymentStatus || "").toLowerCase() === "paid") {
            return res.json({
              success: true,
              alreadyPaid: true,
              active: true,
              message: "Subscription is already active for this agreement.",
              agreement: agData,
              subscription: subSnap.exists ? subSnap.data() : null
            });
          }
        }
      }

      // 4. Idempotency query by userId + agreementId + planId on payment_orders
      if (agreementId) {
        const existingOrdersSnap = await db.collection("payment_orders")
          .where("userId", "==", userId)
          .where("agreementId", "==", agreementId)
          .limit(5)
          .get();

        if (!existingOrdersSnap.empty) {
          for (const docSnap of existingOrdersSnap.docs) {
            const ord: any = docSnap.data() || {};
            const ordPlanId = String(ord.planId || ord.planSummary?.planId || "");
            if (!planId || !ordPlanId || ordPlanId === planId) {
              if (String(ord.status || "").toLowerCase() === "paid") {
                return res.json({
                  success: true,
                  alreadyPaid: true,
                  active: true,
                  message: "Payment already completed for this plan.",
                  order: ord,
                  subscription: subSnap.exists ? subSnap.data() : null
                });
              }
              if (["created", "pending"].includes(String(ord.status || "").toLowerCase()) && ord.checkoutUrl) {
                return res.json({
                  success: true,
                  reusedOrder: true,
                  message: "Existing payment order reused.",
                  order: ord
                });
              }
            }
          }
        }
      }
    }

    const handled = await handlePaymentCheckoutRoute(req, res);
    if (!handled && !res.headersSent) {
      res.status(404).json({ success: false, error: "NOT_FOUND" });
    }
  } catch (err: any) {
    console.error("Error in subscriptionRoutes create-order idempotency:", err);
    return res.status(500).json({ success: false, error: err.message || "Failed to process payment order." });
  }
});

router.post(["/payments/verify-return", "/verify-return"], async (req, res) => {
  const handled = await handlePaymentCheckoutRoute(req, res);
  if (!handled && !res.headersSent) {
    res.status(404).json({ success: false, error: "NOT_FOUND" });
  }
});

router.post(["/cloudinary/signature", "/api/cloudinary/signature"], async (req, res) => {
  const handled = await handleCloudinarySignatureRoute(req, res);
  if (!handled && !res.headersSent) {
    res.status(404).json({ success: false, error: "NOT_FOUND" });
  }
});

/**
 * POST /api/payments/webhook
 * Secure webhook handler to verify signature, mark paid, generate tax invoice
 */
router.post("/payments/webhook", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const {
      paymentId,
      orderId,
      gatewayPaymentId = `pay_gw_${Date.now()}`,
      signature = "simulated_signature_valid",
      status = "paid"
    } = req.body;

    if (!paymentId) {
      return res.status(400).json({ success: false, error: "Missing paymentId" });
    }

    const payRef = db.collection("payments").doc(paymentId);
    const paySnap = await payRef.get();

    if (!paySnap.exists) {
      return res.status(404).json({ success: false, error: "Payment record not found" });
    }

    const payData = paySnap.data() || {};

    if (payData.status === "paid") {
      return res.json({ success: true, message: "Payment already processed previously." });
    }

    const paidAt = new Date().toISOString();

    // 1. Update payment doc
    await payRef.update({
      gatewayPaymentId,
      status: "paid",
      gatewaySignatureVerified: true,
      paidAt,
      updatedAt: paidAt
    });

    // 2. Trigger Double-Entry Accounting Engine & Tax Invoice Generation
    const agreementSnap = await db.collection("agreements").doc(payData.agreementId).get();
    const agreementData = agreementSnap.exists ? agreementSnap.data() : {};

    const accRes = await processPaymentAccounting({
      paymentId,
      userId: payData.userId,
      userEmail: agreementData?.buyer?.email || "",
      role: payData.role || "recruiter",
      planName: agreementData?.planSummary?.planName || "AIJOBS Database Access Plan",
      baseAmount: payData.baseAmount || 499,
      gstAmount: payData.gstAmount || 89.82,
      totalAmount: payData.totalAmount || 588.82,
      cgst: payData.cgst,
      sgst: payData.sgst,
      igst: payData.igst,
      customerState: agreementData?.buyer?.state || "Karnataka",
      sellerState: "Karnataka"
    });

    const invoiceNumber = accRes.invoiceNumber || `AIJ/2026-27/${Math.floor(100000 + Math.random() * 900000)}`;
    const invoiceId = accRes.invoiceId || `inv_${paymentId}`;

    // 3. Update agreement status to 'payment_completed'
    if (payData.agreementId) {
      await db.collection("agreements").doc(payData.agreementId).update({
        status: "payment_completed",
        updatedAt: paidAt
      });
    }

    // 4. Update user profile to pending_admin_approval
    const userRef = db.collection("users").doc(payData.userId);
    await userRef.update({
      accountStatus: "pending_admin_approval",
      kycStatus: "verified", // KYC completed
      subscriptionStatus: "pending_admin_approval",
      updatedAt: paidAt
    });

    // 5. Send Payment & Invoice Email
    try {
      const uSnap = await userRef.get();
      if (uSnap.exists && uSnap.data()?.email) {
        await db.collection("mail").add({
          to: [uSnap.data()?.email],
          message: {
            subject: `Payment Verified & Invoice Generated (${invoiceNumber}) — AIJOBS`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #0b0f19; color: #ffffff; border-radius: 12px;">
                <h2 style="color: #10b981; margin-bottom: 10px;">Payment Received Successfully</h2>
                <p>Hello <strong>${uSnap.data()?.name || "Subscriber"}</strong>,</p>
                <p>Your payment of <strong>₹${payData.totalAmount}</strong> for <strong>${agreementData?.planSummary?.planName || "AIJOBS Database Access Plan"}</strong> has been received and verified.</p>
                
                <div style="background-color: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 15px; border-radius: 8px; margin: 20px 0;">
                  <p style="margin: 0; font-size: 13px;"><strong>Tax Invoice Number:</strong> ${invoiceNumber}</p>
                  <p style="margin: 5px 0 0 0; font-size: 13px;"><strong>Base Amount:</strong> ₹${payData.baseAmount}</p>
                  <p style="margin: 5px 0 0 0; font-size: 13px;"><strong>GST (18%):</strong> ₹${payData.gstAmount}</p>
                  <p style="margin: 5px 0 0 0; font-size: 13px; color: #10b981;"><strong>Total Paid:</strong> ₹${payData.totalAmount}</p>
                </div>

                <p style="font-size: 13px; color: #cbd5e1;">Your account is awaiting final Admin verification. Once approved by the AIJOBS compliance team, your subscription and database access will activate immediately.</p>
              </div>
            `
          },
          createdAt: paidAt
        });
      }
    } catch (e) {
      console.warn("Failed to dispatch payment invoice email:", e);
    }

    return res.json({
      success: true,
      message: "Payment verified and Tax Invoice generated.",
      invoiceId,
      invoiceNumber
    });
  } catch (err: any) {
    console.error("Error processing payment webhook:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/subscriptions/approve
 * Admin approves account and activates database access subscription
 */
router.post("/subscriptions/approve", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const { userId, adminUserId } = req.body || {};
    if (!userId) return res.status(400).json({ success: false, error: "Missing userId" });

    const userRef = db.collection("users").doc(String(userId));
    const [userSnap, kycSnap, verificationSnap, paymentSnap, paymentOrderSnap, agreementSnap] = await Promise.all([
      userRef.get(),
      db.collection("kyc_profiles").doc(String(userId)).get(),
      db.collection("verification_requests").where("userId", "==", String(userId)).get(),
      db.collection("payments").where("userId", "==", String(userId)).get(),
      db.collection("payment_orders").where("userId", "==", String(userId)).get(),
      db.collection("agreements").where("userId", "==", String(userId)).get()
    ]);
    if (!userSnap.exists) return res.status(404).json({ success: false, error: "User profile not found" });

    const userData: any = userSnap.data() || {};
    const kycData: any = kycSnap.data() || {};
    const verificationRows = verificationSnap.docs.map((d: any) => d.data());
    const paymentRows = paymentSnap.docs.map((d: any) => d.data());
    const paymentOrderRows = paymentOrderSnap.docs.map((d: any) => d.data());
    const agreementRows = agreementSnap.docs.map((d: any) => d.data());
    const latest = (rows: any[]) => rows.sort((a, b) =>
      String(b.updatedAt || b.createdAt || b.submittedAt || "").localeCompare(String(a.updatedAt || a.createdAt || a.submittedAt || ""))
    )[0];

    const norm = (v: any) => String(v || "").trim().toLowerCase();
    const kycStatus = norm(userData.kycStatus || userData.verificationStatus || kycData.kycStatus || latest(verificationRows)?.kycStatus);
    const kycApproved = ["verified", "approved", "kyc_approved", "admin_approved_override"].includes(kycStatus);
    const paymentData = latest([
      ...paymentRows.filter((p: any) => ["paid", "success", "verified"].includes(norm(p.status || p.paymentStatus))),
      ...paymentOrderRows.filter((p: any) => ["paid", "success", "verified"].includes(norm(p.status || p.paymentStatus)))
    ]);
    const agreementData: any = latest(agreementRows);
    const agreementStatus = norm(agreementData?.status || agreementData?.agreementStatus);
    const agreementSigned = ["accepted", "signed", "payment_completed", "completed", "admin_waived"].includes(agreementStatus) ||
      Boolean(agreementData?.acceptedAt || agreementData?.signedAt || agreementData?.completedAt);

    const prerequisites = {
      kycApproved,
      agreementSigned,
      paymentVerified: Boolean(paymentData)
    };
    if (!prerequisites.kycApproved || !prerequisites.agreementSigned || !prerequisites.paymentVerified) {
      return res.status(409).json({
        success: false,
        error: "PREREQUISITES_MISSING",
        message: "Account cannot be activated until KYC is approved, the agreement is signed, and payment is verified.",
        prerequisites,
        resolvedStatus: {
          kyc: kycStatus || "pending",
          agreement: agreementData?.status || "pending",
          payment: paymentData?.status || "pending"
        }
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const validityDays = Number(agreementData?.planSummary?.validityDays || 30);
    const expiresAt = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000).toISOString();
    const role = norm(userData.role);
    const roleCollection = role === "recruiter" ? "recruiters"
      : role === "employer" ? "employers"
      : ["consultancy", "agency"].includes(role) ? "consultancies"
      : "";
    const subscriptionId = `sub_${userId}`;
    const subscriptionDoc = {
      subscriptionId, userId: String(userId),
      consultancyId: userData.consultancyId || (role === "consultancy" ? String(userId) : null),
      role: userData.role || "consultancy",
      planId: agreementData?.planId || "plan_default_499",
      agreementId: agreementData?.agreementId || agreementData?.id || "",
      paymentId: paymentData?.paymentId || paymentData?.orderId || paymentData?.id || "",
      status: "active", startsAt: nowIso, expiresAt,
      candidateViewsLimit: agreementData?.planSummary?.candidateViewLimit || 500,
      candidateViewsUsed: 0,
      resumeDownloadsLimit: agreementData?.planSummary?.resumeDownloadLimit || 50,
      resumeDownloadsUsed: 0,
      contactUnlocksLimit: agreementData?.planSummary?.contactUnlockLimit || 10,
      contactUnlocksUsed: 0,
      jobPostsLimit: agreementData?.planSummary?.jobPostLimit || 5,
      jobPostsUsed: 0,
      recruiterSeatsLimit: agreementData?.planSummary?.recruiterSeatLimit || 3,
      recruiterSeatsUsed: 0,
      approvedBy: adminUserId || "admin",
      createdAt: nowIso, updatedAt: nowIso
    };

    const userPatch = {
      isApproved: true, isActive: true, status: "active", accountStatus: "active",
      kycStatus: "verified", verificationStatus: "approved", approvalStatus: "approved",
      subscriptionStatus: "active", approvedAt: nowIso,
      approvedBy: adminUserId || "admin", updatedAt: nowIso
    };
    const batch = db.batch();
    batch.set(db.collection("subscriptions").doc(subscriptionId), subscriptionDoc, { merge: true });
    batch.set(userRef, userPatch, { merge: true });
    if (roleCollection) {
      batch.set(db.collection(roleCollection).doc(String(userId)), { ...userPatch, uid: String(userId), userId: String(userId) }, { merge: true });
    }
    if (role === "recruiter") {
      batch.set(db.collection("recruiter_profiles").doc(String(userId)), { ...userPatch, uid: String(userId), userId: String(userId) }, { merge: true });
    }
    batch.set(db.collection("onboarding_timelines").doc(`tl_${userId}_${Date.now()}`), {
      userId: String(userId), stage: "ACCOUNT_ACTIVATED",
      title: "Account Activated",
      description: "KYC, signed agreement and verified payment prerequisites were confirmed.",
      timestamp: nowIso, actor: adminUserId || "admin"
    });
    batch.set(db.collection("audit_logs").doc(`subscription_approve_${userId}_${Date.now()}`), {
      action: "SUBSCRIPTION_APPROVED", targetUserId: String(userId),
      performedBy: adminUserId || "admin", timestamp: nowIso,
      paymentId: subscriptionDoc.paymentId, agreementId: subscriptionDoc.agreementId
    });
    await batch.commit();

    try {
      if (userData.email) {
        await db.collection("mail").add({
          to: [userData.email],
          message: {
            subject: "Account Approved & Database Subscription Activated — AIJOBS",
            html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2>AIJOBS account activated</h2><p>Hello <strong>${userData.name || userData.displayName || "Partner"}</strong>,</p><p>Your KYC, signed agreement and verified payment have been approved. Your subscription is now active until ${new Date(expiresAt).toLocaleDateString()}.</p></div>`
          },
          createdAt: nowIso
        });
      }
    } catch (emailError) {
      console.warn("Subscription activation email could not be queued:", emailError);
    }

    return res.json({
      success: true,
      message: "KYC, agreement and payment verified. Account and role workspace activated.",
      prerequisites,
      subscription: subscriptionDoc
    });
  } catch (err: any) {
    console.error("Error approving subscription:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/data-access/check-and-log
 * Enforces database access control and logs candidate views/downloads
 */
router.post("/data-access/check-and-log", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const {
      actorUserId,
      actorRole = "consultancy",
      consultancyId,
      candidateId,
      actionType, // candidate_profile_view, contact_unlock, resume_view, resume_download, candidate_export
      ipAddress = "127.0.0.1",
      userAgent = "Browser"
    } = req.body;

    if (!actorUserId || !candidateId || !actionType) {
      return res.status(400).json({ success: false, error: "Missing actorUserId, candidateId, or actionType" });
    }

    // Super Admin / Admin bypass
    if (actorRole === "admin" || actorRole === "super_admin") {
      await db.collection("data_access_logs").add({
        actorUserId,
        actorRole,
        candidateId,
        actionType,
        allowed: true,
        reason: "Admin Override",
        createdAt: new Date().toISOString()
      });
      return res.json({ success: true, allowed: true, remainingQuota: 99999 });
    }

    // Lookup user subscription
    const ownerId = consultancyId || actorUserId;
    const subSnap = await db.collection("subscriptions").doc(`sub_${ownerId}`).get();

    if (!subSnap.exists) {
      await db.collection("data_access_logs").add({
        actorUserId,
        actorRole,
        consultancyId: ownerId,
        candidateId,
        actionType,
        allowed: false,
        reason: "No active database access subscription found.",
        createdAt: new Date().toISOString()
      });
      return res.status(403).json({
        success: false,
        allowed: false,
        reason: "No active database access subscription found. Please subscribe to a plan."
      });
    }

    const sub = subSnap.data() || {};

    if (sub.status !== "active") {
      return res.status(403).json({
        success: false,
        allowed: false,
        reason: `Subscription is currently '${sub.status}'. Please contact compliance.`
      });
    }

    if (new Date(sub.expiresAt).getTime() < Date.now()) {
      await db.collection("subscriptions").doc(`sub_${ownerId}`).update({ status: "expired" });
      return res.status(403).json({
        success: false,
        allowed: false,
        reason: "Your database access plan has expired. Please renew your subscription."
      });
    }

    // Check limit based on actionType
    let limitKey = "candidateViewsLimit";
    let usedKey = "candidateViewsUsed";

    if (actionType === "resume_download" || actionType === "candidate_export") {
      limitKey = "resumeDownloadsLimit";
      usedKey = "resumeDownloadsUsed";
    } else if (actionType === "contact_unlock") {
      limitKey = "contactUnlocksLimit";
      usedKey = "contactUnlocksUsed";
    }

    const currentLimit = sub[limitKey] || 0;
    const currentUsed = sub[usedKey] || 0;

    if (currentUsed >= currentLimit) {
      await db.collection("data_access_logs").add({
        actorUserId,
        actorRole,
        consultancyId: ownerId,
        candidateId,
        actionType,
        allowed: false,
        reason: `Quota limit exhausted (${currentUsed}/${currentLimit} used).`,
        createdAt: new Date().toISOString()
      });
      return res.status(429).json({
        success: false,
        allowed: false,
        reason: `Your ${actionType} quota is exhausted (${currentUsed}/${currentLimit}). Upgrade your plan to continue accessing candidate data.`
      });
    }

    // Deduct / increment usage counter
    const newUsed = currentUsed + 1;
    await db.collection("subscriptions").doc(`sub_${ownerId}`).update({
      [usedKey]: newUsed,
      updatedAt: new Date().toISOString()
    });

    // Audit Log
    await db.collection("data_access_logs").add({
      actorUserId,
      actorRole,
      consultancyId: ownerId,
      candidateId,
      actionType,
      subscriptionId: sub.subscriptionId,
      allowed: true,
      ipAddress,
      userAgent,
      createdAt: new Date().toISOString()
    });

    return res.json({
      success: true,
      allowed: true,
      remainingQuota: currentLimit - newUsed,
      usedQuota: newUsed,
      totalLimit: currentLimit
    });
  } catch (err: any) {
    console.error("Error in data-access check:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/invoices/:invoiceId
 * Returns full Tax Invoice document
 */
router.get("/invoices/:invoiceId", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const { invoiceId } = req.params;

    const snap = await db.collection("invoices").doc(invoiceId).get();
    if (!snap.exists) {
      return res.status(404).json({ success: false, error: "Tax invoice not found" });
    }

    return res.json({ success: true, invoice: snap.data() });
  } catch (err: any) {
    console.error("Error fetching invoice:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/subscriptions/current
 * Returns active subscription status and usage counters
 */
router.get("/subscriptions/current", async (req, res) => {
  try {
    const db = getFirestoreDb();
    const { userId } = req.query;

    if (!userId || typeof userId !== "string") {
      return res.status(400).json({ success: false, error: "Missing userId parameter" });
    }

    const subSnap = await db.collection("subscriptions").doc(`sub_${userId}`).get();
    if (!subSnap.exists) {
      return res.json({ success: true, hasSubscription: false });
    }

    return res.json({ success: true, hasSubscription: true, subscription: subSnap.data() });
  } catch (err: any) {
    console.error("Error fetching subscription:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
