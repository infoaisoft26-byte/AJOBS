import React, { KeyboardEvent, ReactNode, Suspense, lazy, useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Bot, Cookie, Route, Type, User, UserCheck } from "lucide-react";
import { auth, isFirebaseConfigured } from "./firebase";
import { db } from "./firebase";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import CandidateEmailVerification from "./components/CandidateEmailVerification";
import { captureAttribution } from "./utils/attribution";

// Helper function to dynamically import components with automatic retry logic on chunk/network errors
function safeLazy<T extends React.ComponentType<any>>(
  importFn: () => Promise<{ default: T }>,
  componentName: string = "Component"
) {
  return lazy(async () => {
    let attempts = 0;
    while (attempts < 3) {
      try {
        console.log(`[Trace Lazy] ${componentName} loading (attempt ${attempts + 1})...`);
        const module: any = await importFn();
        if (module && !module.default) {
          const fallback = module[componentName] || Object.values(module).find((v) => typeof v === "function");
          if (fallback) {
            return { default: fallback as T };
          }
        }
        console.log(`[Trace Lazy] ${componentName} loaded successfully.`);
        return module;
      } catch (err) {
        attempts++;
        console.warn(`[Trace Lazy] ${componentName} import failed (attempt ${attempts}/3):`, err);
        if (attempts < 3) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        } else {
          console.error(`[Trace Lazy] ${componentName} import permanently failed after 3 attempts.`, err);
          return {
            default: (() => (
              <div className="p-8 max-w-md mx-auto text-center space-y-4 bg-gray-900 border border-red-500/30 rounded-2xl my-12 text-white">
                <AlertTriangle className="w-12 h-12 text-red-500 mx-auto" />
                <h3 className="font-bold text-lg">Failed to Load {componentName}</h3>
                <p className="text-xs text-gray-400">A network or module loading error occurred while loading this view.</p>
                <button
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 text-xs font-bold text-white rounded-xl cursor-pointer"
                >
                  Reload Page
                </button>
              </div>
            )) as unknown as T
          };
        }
      }
    }
    throw new Error(`Failed to load ${componentName}`);
  });
}

// Lazy-loaded dashboard and view components for minimal initial bundle size
const CandidateDashboard = safeLazy(() => import("@/components/CandidateDashboard"), "CandidateDashboard");
const ConsultancyDashboard = safeLazy(() => import("@/components/ConsultancyDashboard"), "ConsultancyDashboard");
const EmployerDashboard = safeLazy(() => import("@/components/employer/EmployerDashboard"), "EmployerDashboard");
const RecruiterDashboard = safeLazy(() => import("@/components/recruiter/RecruiterDashboard"), "RecruiterDashboard");
const AdminDashboard = safeLazy(() => import("@/components/AdminDashboard"), "AdminDashboard");
const EmployeeDashboard = safeLazy(() => import("@/components/employee/EmployeeDashboard"), "EmployeeDashboard");
const VerificationOnboardingView = safeLazy(() => import("@/components/VerificationOnboardingView"), "VerificationOnboardingView");
const JobDetailsLazy = safeLazy(() => import("@/components/JobDetails"), "JobDetails");
const NotificationCenterViewLazy = safeLazy(() =>
  import("@/components/NotificationCenter").then((m) => ({ default: m.NotificationCenterView })),
  "NotificationCenter"
);

// Lazy-loaded secondary pages & modals
const CandidatePreLaunchLoginLazy = safeLazy(() => import("@/components/CandidatePreLaunchLogin"), "CandidatePreLaunchLogin");
const CandidateRegisterLazy = safeLazy(() => import("@/components/CandidateRegister"), "CandidateRegister");
const UnifiedLoginLazy = safeLazy(() => import("@/components/UnifiedLogin"), "UnifiedLogin");
const PublicJobOpeningsLazy = safeLazy(() => import("@/components/PublicJobOpenings"), "PublicJobOpenings");
const CandidatePreLaunchProfileLazy = safeLazy(() => import("@/components/CandidatePreLaunchProfile"), "CandidatePreLaunchProfile");
const InternalPlatformLoginLazy = safeLazy(() => import("@/components/InternalPlatformLogin"), "InternalPlatformLogin");
const AdminLoginLazy = safeLazy(() => import("@/components/AdminLogin"), "AdminLogin");
const PortalLoginLazy = safeLazy(() => import("@/components/portal/PortalLoginSystem").then(m => ({ default: m.PortalLogin })), "PortalLogin");
const PortalSelectionLazy = safeLazy(() => import("@/components/portal/PortalLoginSystem").then(m => ({ default: m.PortalSelection })), "PortalSelection");
const HrmsLandingLazy = safeLazy(() => import("@/components/hrms/HrmsPortalSystem").then(m => ({ default: m.HrmsLanding })), "HrmsLanding");
const HrmsLoginLazy = safeLazy(() => import("@/components/hrms/HrmsPortalSystem").then(m => ({ default: m.HrmsLogin })), "HrmsLogin");
const HrmsRegisterLazy = safeLazy(() => import("@/components/hrms/HrmsPortalSystem").then(m => ({ default: m.HrmsRegister })), "HrmsRegister");
const HrmsCompanyDashboardLazy = safeLazy(() => import("@/components/hrms/HrmsPortalSystem").then(m => ({ default: m.HrmsCompanyDashboard })), "HrmsCompanyDashboard");
const EmployerHiringLandingLazy = safeLazy(() => import("@/components/hiring/EmployerHiringLanding"), "EmployerHiringLanding");
const UnsubscribeViewLazy = safeLazy(() => import("@/components/UnsubscribeView"), "UnsubscribeView");
const ResumeOnboardingLazy = safeLazy(() => import("@/components/ResumeOnboarding"), "ResumeOnboarding");
const AuthModalLazy = safeLazy(() => import("@/components/AuthModal"), "AuthModal");
const CompanySectionLazy = safeLazy(() => import("@/components/CompanySection"), "CompanySection");
const ThreeDBackgroundLazy = safeLazy(() => import("@/components/ThreeDBackground"), "ThreeDBackground");
const GlobalChatbotLazy = safeLazy(() =>
  import("@/components/GlobalChatbot").then((m) => ({ default: m.GlobalChatbot })),
  "GlobalChatbot"
);

// Production infrastructure components
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DashboardSkeleton, GeneralLoading } from "@/components/LoadingSkeleton";
import { CookieConsent } from "@/components/CookieConsent";
import { CustomCursor } from "@/components/CustomCursor";
import { ToastProvider, useToast } from "@/components/GlobalToast";
import Header from "@/components/Header";
import LandingPage from "@/components/PremiumCandidateHomepage";
import LegalModal from "@/components/LegalModal";
import CandidateConversionDock from "@/components/CandidateConversionDock";
import { NotFoundView } from "@/components/ErrorViews";
import PublicFooter from "@/components/PublicFooter";
import UnpublishedSection, { UNPUBLISHED_SECTIONS } from "@/components/UnpublishedSection";
import OfficialContactDock from "@/components/OfficialContactDock";
import { type BackgroundMode } from "@/components/ThreeDBackground";
import { LanguageProvider } from "@/context/LanguageContext";
import { GlobalMarketplaceProvider } from "@/context/GlobalMarketplaceContext";
import { initGA, trackPageView, trackInteraction } from "@/utils/analytics";
import { validateEnvironment } from "@/utils/envValidation";
import { getOrCreateUserProfile, initializeUserCollectionsAndDocs } from "@/services/dbInitService";
import { isAdminRole, normalizeRole, routeUserByRole } from "@/utils/roleUtils";
import type { UserProfile } from "@/types";
import type { HrmsWorkspaceUser } from "@/types/hrms";
import { clearUserSessionState } from "@/utils/authSession";

// Route Guards
import CandidatePreLaunchGuard from "@/components/guards/CandidatePreLaunchGuard";
import InternalAccessGuard from "@/components/guards/InternalAccessGuard";
import AdminGuard from "@/components/guards/AdminGuard";
import RoleBasedGuard from "@/components/guards/RoleBasedGuard";

function PageTransitionParticles({ triggerKey }: { triggerKey: string }) {
  return null;
}

interface ProtectedRouteProps {
  user: UserProfile | null;
  allowedRoles: string[];
  fallbackView: string;
  setActiveView: (view: string) => void;
  setAuthMode: (mode: "signin" | "signup" | null) => void;
  children: React.ReactNode;
}

function ProtectedRoute({ 
  user, 
  allowedRoles, 
  fallbackView, 
  setActiveView, 
  setAuthMode, 
  children 
}: ProtectedRouteProps) {
  const normRole = normalizeRole(user?.role);
  const normalizedAllowed = allowedRoles.map(r => normalizeRole(r));

  useEffect(() => {
    if (!user) {
      setAuthMode("signin");
      setActiveView(fallbackView);
    } else if (user && !normalizedAllowed.includes(normRole) && !allowedRoles.includes(user.role || "")) {
      setActiveView(fallbackView);
    }
  }, [user, allowedRoles, fallbackView, setActiveView, setAuthMode, normRole, normalizedAllowed]);

  if (!user) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 glass rounded-2xl border border-white/10 my-12 bg-gray-900/40">
        <AlertTriangle className="w-12 h-12 text-indigo-400 mx-auto animate-bounce" />
        <h3 className="font-bold text-white text-lg">Dashboard Access Locked</h3>
        <p className="text-xs text-gray-400">Please login or register to access the intelligence portals.</p>
        <button 
          onClick={() => setAuthMode("signin")}
          className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white rounded-xl transition-all cursor-pointer"
        >
          Sign In Now
        </button>
      </div>
    );
  }

  if (user && !normalizedAllowed.includes(normRole) && !allowedRoles.includes(user.role || "")) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 glass rounded-2xl border border-white/10 my-12 bg-gray-900/40">
        <AlertTriangle className="w-12 h-12 text-red-400 mx-auto" />
        <h3 className="font-bold text-white text-lg">Access Denied</h3>
        <p className="text-xs text-gray-400">Your current role profile ("{user.role}") does not possess authorized clearance to access this department workspace.</p>
        <button 
          onClick={() => setActiveView("home")}
          className="w-full py-2.5 bg-red-600 hover:bg-red-500 text-xs font-bold text-white rounded-xl transition-all duration-200 cursor-pointer"
        >
          Return to Hub
        </button>
      </div>
    );
  }

  return <>{children}</>;
}

// Paths without their own route above that existing links and dashboards still use.
// They keep the previous behaviour (home / role redirect) instead of showing "not found".
const OTHER_APP_PATHS = [
  "/index.html", "/unsubscribe", "/dashboard", "/applications", "/signup", "/invite",
  "/careers", "/support", "/security", "/refund", "/access-error",
];
const APP_PATH_PREFIXES = [
  "/admin", "/superadmin", "/super_admin", "/candidate", "/recruiter", "/employer",
  "/consultancy", "/internal", "/hrms", "/hire", "/agreements", "/interviews", "/payments", "/resume",
];
function isKnownAppPath(path: string) {
  return OTHER_APP_PATHS.includes(path) || APP_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function MainAppContent() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [hrmsUser, setHrmsUser] = useState<HrmsWorkspaceUser | null>(null);
  const [activeView, setActiveView] = useState<string>(() => {
    if (typeof window !== "undefined" && window.location.pathname === "/unsubscribe") {
      return "unsubscribe";
    }
    return "home";
  });
  const [activeCompanyPage, setActiveCompanyPage] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(null);
  const [authRole, setAuthRole] = useState<"candidate" | "consultancy" | "employer" | "recruiter" | undefined>(undefined);
  const [internalLoginRole, setInternalLoginRole] = useState<"recruiter" | "consultancy" | "employer" | undefined>(undefined);
  const [portalLoginRole, setPortalLoginRole] = useState<"recruiter" | "consultancy" | "admin" | undefined>(undefined);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [authLoading, setAuthLoading] = useState(true);
  const [threeDMode, setThreeDMode] = useState<BackgroundMode>(() => {
    if (typeof localStorage !== "undefined") {
      return (localStorage.getItem("aijobs_3d_mode") as BackgroundMode) || "neural";
    }
    return "neural";
  });
  const { showToast } = useToast();

  const handleThreeDModeChange = (newMode: BackgroundMode) => {
    setThreeDMode(newMode);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("aijobs_3d_mode", newMode);
    }
  };

  // On client startup: initialize telemetry, service worker, and env validation
  useEffect(() => {
    // Register PWA Service Worker
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker
          .register("/sw.js")
          .then((reg) => {
            console.log("[PWA Service Worker] Connected to offline scope:", reg.scope);
          })
          .catch((err) => {
            console.error("[PWA Service Worker] Failed to register:", err);
          });
      });
    }

    // Initialize Analytics
    initGA();

    // Client-side environment validations
    const validation = validateEnvironment();
    if (!validation.isValid) {
      validation.errors.forEach((err) => console.error("[Production Env Error]:", err));
    }
    validation.warnings.forEach((warn) => console.warn("[Production Env Warning]:", warn));
  }, []);

  // Global keyboard shortcut listeners (Cmd+D or Ctrl+D) to navigate to the dashboard
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "d")) {
        e.preventDefault();
        console.log("[Shortcut] Navigating to dashboard...");
        setActiveView("dashboard");
        window.dispatchEvent(new CustomEvent("navigate-to-dashboard-overview"));
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  // SEO: Dynamic meta tags, Open Graph, and Structured Data (JSON-LD)
  useEffect(() => {
    const metaMap: Record<string, { title: string; desc: string }> = {
      home: {
        title: "AIJOBS | AI-Powered Recruitment & Job Matching Platform",
        desc: "AIJOBS connects candidates, recruiters, employers and consultancies through AI-powered job matching, recruitment workflows and candidate management tools."
      },
      "privacy-policy": {
        title: "Privacy Policy | AIJOBS",
        desc: "AIJOBS Privacy Policy - Learn how candidate and recruiter data is protected and handled securely on AIJOBS."
      },
      terms: {
        title: "Terms of Service | AIJOBS",
        desc: "AIJOBS Terms of Service and User Conduct Guidelines for candidates, recruiters, employers, and consultancies."
      },
      about: {
        title: "About AIJOBS | AI-Powered Recruitment Platform",
        desc: "Learn about AIJOBS, an AI-powered recruitment platform connecting job seekers with recruiters, employers and consultancies."
      },
      "how-it-works": {
        title: "How It Works | AIJOBS",
        desc: "Learn how AIJOBS simplifies recruitment for candidates, recruiters, employers, and consultancies with AI-powered job matching."
      },
      jobs: {
        title: "Explore Job Openings | AIJOBS",
        desc: "Discover and apply for top careers and job opportunities on AIJOBS."
      },
      contact: {
        title: "Contact Us | AIJOBS",
        desc: "Get in touch with the AIJOBS support team for inquiries, support, and platform assistance."
      },
      dashboard: {
        title: "Recruitment Workspace Dashboard | AIJOBS",
        desc: "Manage candidate evaluation stages, resumes, active matches, and live communications seamlessly on your private dashboard."
      },
      notifications: {
        title: "Secure Communication Gateways | AIJOBS",
        desc: "Access instant updates from system endpoints and automated email notifications dispatch logs."
      },
      hrms: {
        title: "AIJOBS HRMS | Payroll, Attendance & Employee Management",
        desc: "AIJOBS HRMS is a secure multi-company platform for employee management, attendance, leave, payroll, payslips and recruitment."
      },
      "hrms-login": {
        title: "HRMS Login | AIJOBS",
        desc: "Secure company administrator and employee login for AIJOBS HRMS."
      },
      "hrms-register": {
        title: "Start HRMS Free Trial | AIJOBS",
        desc: "Create your company workspace and start a 14-day AIJOBS HRMS trial."
      },
      "hrms-dashboard": {
        title: "Company HRMS Dashboard | AIJOBS",
        desc: "Manage employees, attendance, leave, payroll and company HR operations securely."
      },
      "employer-landing": {
        title: "Hire Verified Candidates Faster | AIJOBS Employer Solutions",
        desc: "Post jobs, access 100,000+ verified engineering candidates, and deploy autonomous AI screening agents on AIJOBS."
      }
    };

    const currentMeta = activeView === "not-found"
      ? { title: "Page not found | AIJOBS", desc: "The page you requested does not exist." }
      : metaMap[activeView] || metaMap.home;
    document.querySelector('meta[name="robots"]')?.setAttribute(
      "content",
      activeView === "not-found" ? "noindex" : "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
    );
    document.title = currentMeta.title;

    // Track dynamic page view
    trackPageView(window.location.pathname + "#" + activeView, currentMeta.title);

    // Update Meta Description
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement("meta");
      metaDesc.setAttribute("name", "description");
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute("content", currentMeta.desc);

    // Inject/Update structured JSON-LD data dynamically
    const schemaId = "aijobs-structured-schema";
    let schemaScript = document.getElementById(schemaId);
    if (!schemaScript) {
      schemaScript = document.createElement("script");
      schemaScript.setAttribute("id", schemaId);
      schemaScript.setAttribute("type", "application/ld+json");
      document.head.appendChild(schemaScript);
    }
    
    schemaScript.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "AIJOBS",
      "alternateName": "AIJOBS Recruitment Platform",
      "url": window.location.origin,
      "description": currentMeta.desc,
      "applicationCategory": "BusinessApplication, Recruitment",
      "operatingSystem": "All",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "INR"
      }
    });
  }, [activeView]);

  // Sync auth state
  useEffect(() => {
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    const unsubscribe = auth.onAuthStateChanged(async (fbUser) => {
      setAuthLoading(true);
      if (fbUser) {
        const writePresence = () => setDoc(doc(db, "users", fbUser.uid), {
          isOnline: true,
          lastActiveAt: new Date().toISOString(),
          lastLogin: new Date().toISOString()
        }, { merge: true }).catch(() => {});
        await writePresence();
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(writePresence, 60000);
        let profile: UserProfile | null = null;
        try {
          // Attempt 1: Fetch or auto-create profile snapshot
          profile = await getOrCreateUserProfile(fbUser);
        } catch (err) {
          console.error("[Auth] Error fetching user profile snapshot, retrying once...", err);
          try {
            // Attempt 2: Retry loading profile once before fallback
            await new Promise((res) => setTimeout(res, 300));
            profile = await getOrCreateUserProfile(fbUser);
          } catch (retryErr) {
            console.error("[Auth] Retry fetch for user profile snapshot failed:", retryErr);
          }
        }

        if (profile) {
          // Older/manually-created Firestore profiles may not contain a name.
          // Normalize it once so shared headers and dashboards never crash while
          // rendering an avatar initial with `.charAt()`.
          const safeProfile: UserProfile = {
            ...profile,
            name: profile.name || fbUser.displayName || fbUser.email?.split("@")[0] || "AIJOBS User",
            email: profile.email || fbUser.email || ""
          };
          profile = safeProfile;
          setUser(safeProfile);
          const normRole = normalizeRole(profile.role);
          console.log(`[Trace Auth] Authenticated UID: ${fbUser.uid}, Resolved Role: ${profile.role}, Normalized Role: ${normRole}`);
          trackInteraction("login_success", "auth", profile.role);

          if (isAdminRole(profile.role)) {
            console.log(`[Trace Auth] Admin role detected. ActiveView: ${activeView}`);
            if (activeView === "admin-login" || activeView === "home" || activeView === "internal-login") {
              console.log("[Trace Auth] Routing admin to 'admin-dashboard'");
              setActiveView("admin-dashboard");
            }
          } else if (normRole === "candidate") {
            const currentPath = window.location.pathname;
            if (currentPath === "/candidate-login" || currentPath === "/login" || activeView === "candidate-login" || activeView === "internal-login") {
              setActiveView("dashboard");
            }
          } else if (normRole === "recruiter") {
            setActiveView("internal-recruiter");
          } else if (normRole === "consultancy") {
            setActiveView("internal-consultancy");
          } else if (normRole === "employer") {
            setActiveView("internal-employer");
          }
        } else {
          // Default fallback for missing profile - MUST default to candidate
          const defaultProfile: UserProfile = {
            uid: fbUser.uid,
            name: fbUser.displayName || fbUser.email?.split("@")[0] || "User Desk",
            email: fbUser.email || "",
            role: "candidate",
            profileImage: fbUser.photoURL || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(fbUser.uid)}`,
            createdAt: new Date().toISOString(),
            lastLogin: new Date().toISOString(),
            status: "active",
            subscription: "Enterprise Access"
          };
          setUser(defaultProfile);
        }
      } else {
        if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
        setUser(null);
      }
      setAuthLoading(false);
    });

    return () => { unsubscribe(); if (heartbeatTimer) clearInterval(heartbeatTimer); };
  }, []);

  // Handle URL Routing & Popstate
  useEffect(() => {
    captureAttribution();
    const path = window.location.pathname;
    const searchParams = new URLSearchParams(window.location.search);
    const searchJobId = searchParams.get("jobId");

    const routePath = (rawPath: string) => {
      const p = rawPath.replace(/\/+$/, "") || "/";
      if (p === "/candidate-register" || p === "/candidate/register" || p === "/register") {
        setActiveView("candidate-register");
      } else if (searchJobId) {
        setActiveView(`job-details-${searchJobId}`);
      } else if (p.startsWith("/jobs/")) {
        const parts = p.split("-");
        const jId = parts[parts.length - 1];
        if (jId) setActiveView(`job-details-${jId}`);
      } else if (p === "/candidate-login") {
        setActiveView("candidate-login");
      } else if (p === "/candidate/pre-launch-profile") {
        setActiveView("pre-launch-profile");
      } else if (p === "/portal-login") {
        setActiveView("portal-login");
      } else if (p === "/hire" || p === "/hire/" || p === "/employer/hire" || p === "/want-to-hire") {
        setActiveView("employer-landing");
      } else if (p === "/hrms" || p === "/hrms/") {
        setActiveView("hrms");
      } else if (p === "/hrms/login") {
        setActiveView("hrms-login");
      } else if (p === "/hrms/register") {
        setActiveView("hrms-register");
      } else if (p === "/hrms/dashboard") {
        setActiveView("hrms-dashboard");
      } else if (p === "/recruiter/login" || p === "/recruiter-login") {
        setPortalLoginRole("recruiter"); setActiveView("portal-role-login");
      } else if (p === "/consultancy/login" || p === "/consultancy-login") {
        setPortalLoginRole("consultancy"); setActiveView("portal-role-login");
      } else if (p === "/employer/login" || p === "/employer-login") {
        setInternalLoginRole("employer"); setActiveView("internal-login");
      } else if (p === "/internal-login") {
        setInternalLoginRole(undefined);
        setActiveView("internal-login");
      } else if (p === "/admin-login" || p === "/admin/login") {
        setPortalLoginRole("admin"); setActiveView("portal-role-login");
      } else if (p === "/admin/dashboard" || p.startsWith("/admin")) {
        setActiveView("admin-dashboard");
      } else if (p === "/internal/candidate") {
        setActiveView("internal-candidate");
      } else if (p === "/internal/employer") {
        setActiveView("internal-employer");
      } else if (p === "/internal/consultancy") {
        setActiveView("internal-consultancy");
      } else if (p === "/resume/onboarding") {
        setActiveView("resume-onboarding");
      } else if (p === "/candidate/profile" || p === "/candidate/dashboard") {
        setActiveView("dashboard");
      } else if (p.startsWith("/recruiter/") || p.startsWith("/employer/") || p === "/recruiter" || p === "/employer") {
        setActiveView("dashboard");
      } else if (p === "/privacy-policy" || p === "/privacy") {
        setActiveView("privacy-policy");
      } else if (p === "/terms" || p === "/terms-of-service") {
        setActiveView("terms");
      } else if (p === "/about" || p === "/about-us") {
        setActiveView("about");
      } else if (p === "/contact" || p === "/contact-us") {
        setActiveView("contact");
      } else if (p === "/how-it-works") {
        setActiveView("how-it-works");
      } else if (p === "/jobs" || p === "/jobs/") {
        setActiveView("jobs");
      } else if (p === "/login") {
        setActiveView("login");
      } else if (p === "/") {
        setActiveView("home");
      } else if (!isKnownAppPath(p)) {
        setActiveView("not-found");
      }
    };

    routePath(path);

    const handlePopState = () => {
      routePath(window.location.pathname);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Theme support
  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    if (nextTheme === "light") {
      document.documentElement.classList.add("light");
      document.body.style.backgroundColor = "#f3f4f6";
      document.body.style.color = "#111827";
    } else {
      document.documentElement.classList.remove("light");
      document.body.style.backgroundColor = "#030712";
      document.body.style.color = "#f9fafb";
    }
    showToast(`Interface switched to ${nextTheme} mode`, "info", 1500);
  };

  // Header and homepage menu entries. "For Employers" has its own page at /hire.
  const openCompanyPage = (page: string) => {
    if (page === "employers") {
      window.location.assign("/hire");
      return;
    }
    setActiveCompanyPage(page);
  };

  const handleLogout = async () => {
    try {
      clearUserSessionState();
      await auth.signOut();
      setUser(null);
      setHrmsUser(null);
      setActiveView("home");
      if (typeof window !== "undefined") {
        window.history.pushState({}, "", "/");
      }
      showToast("Workspace session terminated successfully", "success");
      trackInteraction("logout", "auth");
    } catch (err) {
      console.error(err);
      clearUserSessionState();
      setUser(null);
      setHrmsUser(null);
      setActiveView("home");
      showToast("Session terminated", "info");
    }
  };

  const handleAuthSuccess = (profile: UserProfile, targetRoute?: string) => {
    setUser(profile);
    routeUserByRole(profile, (v) => setActiveView(v));
    showToast(`Authenticated as: ${profile.name || "User"}`, "success");
  };

  const handleUpdateUserRole = async (selectedRole: "candidate" | "consultancy" | "employer" | "admin") => {
    if (!user) return;
    setAuthLoading(true);
    try {
      // 1. Initialize Firestore collections and docs
      const updatedProfile = await initializeUserCollectionsAndDocs(
        { uid: user.uid, email: user.email, displayName: user.name },
        selectedRole,
        user.name
      );
      
      // 2. Set user state
      setUser(updatedProfile);
      showToast(`Workspace configured successfully: ${selectedRole}`, "success");
    } catch (err) {
      console.error("Error setting user role:", err);
      showToast("Failed to initialize selected workspace", "error");
    } finally {
      setAuthLoading(false);
    }
  };

  const renderDashboardByRole = () => {
    if (!user) {
      return (
        <div id="dashboard-locked-fallback" className="p-8 max-w-md mx-auto text-center space-y-4 glass rounded-2xl border border-white/10 my-12 bg-gray-900/40">
          <AlertTriangle className="w-12 h-12 text-indigo-400 mx-auto animate-bounce" />
          <h3 className="font-bold text-white text-lg">Dashboard Access Locked</h3>
          <p className="text-xs text-gray-400">Please login or register to access the intelligence portals.</p>
          <button 
            id="btn-signin-fallback"
            onClick={() => setAuthMode("signin")}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white rounded-xl transition-all cursor-pointer"
          >
            Sign In Now
          </button>
        </div>
      );
    }

    const normRole = normalizeRole(user.role);

    switch (normRole) {
      case "employee":
        return (
          <ProtectedRoute 
            user={user} 
            allowedRoles={["employee", "admin", "super_admin"]} 
            fallbackView="home" 
            setActiveView={setActiveView} 
            setAuthMode={setAuthMode}
          >
            <ErrorBoundary componentName="EmployeeDashboard" onLogout={handleLogout}>
              <Suspense fallback={<DashboardSkeleton />}>
                <EmployeeDashboard user={user} onLogout={handleLogout} />
              </Suspense>
            </ErrorBoundary>
          </ProtectedRoute>
        );
      case "candidate":
        {
          const isEmailVerified = auth.currentUser?.emailVerified === true || user.emailVerified === true;
          if (!isEmailVerified) {
            return (
              <CandidateEmailVerification
                user={user}
                candidateName={user.name}
                onVerified={(verifiedProfile) => {
                  setUser(verifiedProfile);
                }}
                onSignOut={handleLogout}
              />
            );
          }
          return (
            <ProtectedRoute 
              user={user} 
              allowedRoles={["candidate", "admin", "super_admin"]} 
              fallbackView="home" 
              setActiveView={setActiveView} 
              setAuthMode={setAuthMode}
            >
              <CandidateDashboard userId={user.uid} userName={user.name} />
            </ProtectedRoute>
          );
        }
      case "consultancy":
        {
          const hasPaidPlan = 
            String(user.paymentStatus || "").toLowerCase() === "paid" || 
            String(user.subscriptionStatus || "").toLowerCase() === "active" ||
            String(user.accountStatus || "").toLowerCase() === "active_limited";
          const isVerified = (user.isApproved === true && user.status === "active") || user.kycStatus === "verified" || user.kycStatus === "approved";
          if (!hasPaidPlan && (!isVerified || user.accountStatus === "pending_verification" || user.accountStatus === "suspended_for_review" || user.accountStatus === "resubmission_required")) {
            return (
              <VerificationOnboardingView 
                user={user} 
                onLogout={handleLogout} 
                onStatusUpdate={() => {
                  auth.currentUser && getOrCreateUserProfile(auth.currentUser).then(setUser);
                }} 
              />
            );
          }
          return (
            <ProtectedRoute 
              user={user} 
              allowedRoles={["consultancy", "admin", "super_admin"]} 
              fallbackView="home" 
              setActiveView={setActiveView} 
              setAuthMode={setAuthMode}
            >
              <ConsultancyDashboard userId={user.uid} userName={user.name} />
            </ProtectedRoute>
          );
        }
      case "employer":
        {
          const hasPaidPlan = 
            String(user.paymentStatus || "").toLowerCase() === "paid" || 
            String(user.subscriptionStatus || "").toLowerCase() === "active" ||
            String(user.accountStatus || "").toLowerCase() === "active_limited";
          const isVerified = (user.isApproved === true && user.status === "active") || user.kycStatus === "verified" || user.kycStatus === "approved";
          if (!hasPaidPlan && (!isVerified || user.accountStatus === "pending_verification" || user.accountStatus === "suspended_for_review" || user.accountStatus === "resubmission_required")) {
            return (
              <VerificationOnboardingView 
                user={user} 
                onLogout={handleLogout} 
                onStatusUpdate={() => {
                  auth.currentUser && getOrCreateUserProfile(auth.currentUser).then(setUser);
                }} 
              />
            );
          }
          return (
            <ProtectedRoute 
              user={user} 
              allowedRoles={["employer", "admin", "super_admin"]} 
              fallbackView="home" 
              setActiveView={setActiveView} 
              setAuthMode={setAuthMode}
            >
              <EmployerDashboard userId={user.uid} userName={user.name} userRole={user.role} onLogout={handleLogout} />
            </ProtectedRoute>
          );
        }
      case "recruiter":
        {
          const hasPaidPlan = 
            String(user.paymentStatus || "").toLowerCase() === "paid" || 
            String(user.subscriptionStatus || "").toLowerCase() === "active" ||
            String(user.accountStatus || "").toLowerCase() === "active_limited";
          const isVerified = (user.isApproved === true && user.status === "active") || user.kycStatus === "verified" || user.kycStatus === "approved";
          if (!hasPaidPlan && (!isVerified || user.accountStatus === "pending_verification" || user.accountStatus === "suspended_for_review" || user.accountStatus === "resubmission_required")) {
            return (
              <VerificationOnboardingView 
                user={user} 
                onLogout={handleLogout} 
                onStatusUpdate={() => {
                  auth.currentUser && getOrCreateUserProfile(auth.currentUser).then(setUser);
                }} 
              />
            );
          }
          return (
            <ProtectedRoute 
              user={user} 
              allowedRoles={["recruiter", "admin", "super_admin"]} 
              fallbackView="home" 
              setActiveView={setActiveView} 
              setAuthMode={setAuthMode}
            >
              <RecruiterDashboard userId={user.uid} userName={user.name} userRole={user.role} onLogout={handleLogout} />
            </ProtectedRoute>
          );
        }
      case "admin":
      case "superadmin":
      case "super_admin":
        console.log(`[Trace Route] Selected route for admin role '${normRole}' (raw: ${user.role}, UID: ${user.uid}): AdminDashboard`);
        return (
          <ProtectedRoute 
            user={user} 
            allowedRoles={["admin", "superadmin", "super_admin"]} 
            fallbackView="home" 
            setActiveView={setActiveView} 
            setAuthMode={setAuthMode}
          >
            <ErrorBoundary componentName="AdminDashboard" onLogout={handleLogout}>
              <Suspense fallback={<DashboardSkeleton />}>
                <AdminDashboard userId={user.uid} userName={user.name} />
              </Suspense>
            </ErrorBoundary>
          </ProtectedRoute>
        );
      default:
        return (
          <div id="dashboard-role-selector" className="p-8 max-w-lg mx-auto text-center space-y-4 glass rounded-2xl border border-red-500/30 my-12 bg-gray-900/60 shadow-2xl backdrop-blur-md">
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-300 border border-red-500/30 uppercase tracking-wider shadow-sm">
                <UserCheck className="w-3.5 h-3.5 text-red-400" /> Access Configuration Error
              </span>
            </div>
            <AlertTriangle className="w-10 h-10 text-red-400 mx-auto" />
            <h3 className="font-bold text-white text-lg">Unassigned Role Configuration</h3>
            <p className="text-xs text-gray-300">
              Your profile role ("{user.role || "unknown"}") is not recognized or assigned to a designated workspace. Please select your workspace account type below:
            </p>
            <div className="grid grid-cols-2 gap-4 pt-4">
              <button 
                id="btn-select-candidate"
                onClick={() => handleUpdateUserRole("candidate")}
                className="py-2.5 px-3 bg-indigo-600/20 hover:bg-indigo-600/40 text-xs font-bold text-indigo-300 rounded-xl border border-indigo-500/30 hover:border-indigo-400 transition-all duration-200 cursor-pointer"
              >
                Candidate Workspace
              </button>
              <button 
                id="btn-select-employer"
                onClick={() => handleUpdateUserRole("employer")}
                className="py-2.5 px-3 bg-pink-600/20 hover:bg-pink-600/40 text-xs font-bold text-pink-300 rounded-xl border border-pink-500/30 hover:border-pink-400 transition-all duration-200 cursor-pointer"
              >
                Recruiter Workspace
              </button>
              <button 
                id="btn-select-consultancy"
                onClick={() => handleUpdateUserRole("consultancy")}
                className="py-2.5 px-3 bg-emerald-600/20 hover:bg-emerald-600/40 text-xs font-bold text-emerald-300 rounded-xl border border-emerald-500/30 hover:border-emerald-400 transition-all duration-200 cursor-pointer"
              >
                Consultancy Agency
              </button>
              <button 
                id="btn-select-admin"
                onClick={() => handleUpdateUserRole("admin")}
                className="py-2.5 px-3 bg-yellow-600/20 hover:bg-yellow-600/40 text-xs font-bold text-yellow-300 rounded-xl border border-yellow-500/30 hover:border-yellow-400 transition-all duration-200 cursor-pointer"
              >
                Administrator Desk
              </button>
            </div>
          </div>
        );
    }
  };

  // Deferred 3D background mounting so DOM paint completes first. This is an
  // in-homepage enhancement only and does not block or replace page content.
  const [mount3D, setMount3D] = useState(false);
  const [showChatbot, setShowChatbot] = useState(false);
  const [assistantEnabled, setAssistantEnabled] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, "system_settings", "global_config"),
      (snapshot) => {
        const config = snapshot.data()?.aiConfig || {};
        const role = normalizeRole(user?.role) || "guest";
        const roleKey: Record<string, string> = {
          guest: "publicAssistantEnabled",
          candidate: "candidateAssistantEnabled",
          recruiter: "recruiterAssistantEnabled",
          employer: "recruiterAssistantEnabled",
          consultancy: "consultancyAssistantEnabled",
          employee: "employeeAssistantEnabled",
          admin: "adminAssistantEnabled",
          superadmin: "adminAssistantEnabled",
          super_admin: "adminAssistantEnabled"
        };
        const enabled = config.assistantEnabled !== false &&
          config.maintenanceMode !== true &&
          config[roleKey[role] || "publicAssistantEnabled"] !== false;
        setAssistantEnabled(enabled);
        if (!enabled) setShowChatbot(false);
      },
      (error) => {
        console.warn("AI Assistant settings listener notice:", error);
        setAssistantEnabled(true);
      }
    );
    return unsubscribe;
  }, [user?.role]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setMount3D(true);
    }, 200);
    return () => clearTimeout(timer);
  }, []);

  // Public pages render independently of Firebase auth restoration so there is
  // never a startup/auth loader between the browser and public page content.
  // Protected workspaces keep their existing auth-loading behavior.
  const isPublicView = [
    "home",
    "how-it-works",
    "privacy-policy",
    "terms",
    "about",
    "contact",
    "jobs",
    "public-jobs",
    "login",
    "unified-login",
    "candidate-login",
    "candidate-register",
    "portal-login",
    "portal-role-login",
    "employer-landing",
    "hire",
    "not-found"
  ].includes(activeView);

  return (
    <div className={`min-h-screen flex flex-col font-sans relative overflow-hidden transition-colors duration-300 ${
      theme === "dark" ? "bg-[#020204] text-white" : "bg-gray-100 text-gray-900"
    }`}>
      {/* Interactive 5D Custom Cursor */}
      <CustomCursor />

      {/* Global 3D Interactive React Three Fiber Canvas Background (Deferred) */}
      {theme === "dark" && mount3D && (
        <Suspense fallback={null}>
          <ThreeDBackgroundLazy mode={threeDMode} />
        </Suspense>
      )}

      {/* Header */}
      {activeView !== "dashboard" && activeView !== "employer-landing" && !activeView.startsWith("hrms") && (
        <Header
          user={user}
          onLogout={handleLogout}
          onShowAuth={(mode) => setAuthMode(mode || "signin")}
          activeView={activeView}
          setActiveView={(view) => {
            setActiveView(view);
            if (view === "dashboard" && !user) {
              setAuthMode("signin");
              setActiveView("home");
              showToast("Please authenticate to access recruitment dashboard", "warning");
            }
          }}
          onOpenCompanyPage={openCompanyPage}
          theme={theme}
          toggleTheme={toggleTheme}
          threeDMode={threeDMode}
          onThreeDModeChange={handleThreeDModeChange}
        />
      )}

      {!isFirebaseConfigured && (
        <div className="bg-yellow-500/10 border-b border-yellow-500/20 px-4 py-2 text-center text-xs text-yellow-300 flex items-center justify-center gap-2 z-20">
          <AlertTriangle className="w-4 h-4 text-yellow-400" />
          <span>Firebase connection is inactive (empty or placeholder keys). Please update configuration under settings. Standard authentication is run in sandbox demo mode.</span>
        </div>
      )}

      {/* Main Panel Routing with Lazy Loading & Skeletons */}
      <main className="flex-1 w-full relative">
        <PageTransitionParticles triggerKey={activeView} />
        <ErrorBoundary>
          {authLoading && !isPublicView ? (
            <div className="flex items-center justify-center h-96">
              <span className="text-sm text-gray-400 font-mono animate-pulse">Establishing Secure Workspace Connect...</span>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeView}
                initial={{ opacity: 0, y: 15, scale: 0.98, filter: "blur(8px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -15, scale: 1.02, filter: "blur(12px)" }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="w-full min-h-full"
              >
                {activeView === "not-found" ? (
                  <NotFoundView onBackToHome={() => { window.history.pushState({}, "", "/"); setActiveView("home"); }} />
                ) : activeView === "unsubscribe" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <UnsubscribeViewLazy />
                  </Suspense>
                ) : activeView === "employer-landing" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <EmployerHiringLandingLazy
                      onGoToEmployerLogin={() => {
                        setInternalLoginRole("employer");
                        window.history.pushState({}, "", "/employer/login");
                        setActiveView("internal-login");
                      }}
                      onGoToCandidateLogin={() => {
                        window.history.pushState({}, "", "/candidate-login");
                        setActiveView("candidate-login");
                      }}
                      onGoToPostJob={() => {
                        if (user && (user.role === "employer" || user.role === "admin")) {
                          window.history.pushState({}, "", "/internal/employer");
                          setActiveView("internal-employer");
                        } else {
                          setInternalLoginRole("employer");
                          window.history.pushState({}, "", "/employer/login");
                          setActiveView("internal-login");
                        }
                      }}
                      onGoToCandidateSearch={() => {
                        if (user && (user.role === "employer" || user.role === "admin")) {
                          window.history.pushState({}, "", "/internal/employer");
                          setActiveView("internal-employer");
                        } else {
                          setInternalLoginRole("employer");
                          window.history.pushState({}, "", "/employer/login");
                          setActiveView("internal-login");
                        }
                      }}
                      onGoToPricing={() => {
                        if (user && (user.role === "employer" || user.role === "admin")) {
                          window.history.pushState({}, "", "/internal/employer");
                          setActiveView("internal-employer");
                        } else {
                          setInternalLoginRole("employer");
                          window.history.pushState({}, "", "/employer/login");
                          setActiveView("internal-login");
                        }
                      }}
                    />
                  </Suspense>
                ) : activeView === "hrms" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <HrmsLandingLazy
                      onLogin={() => { window.history.pushState({}, "", "/hrms/login"); setActiveView("hrms-login"); }}
                      onRegister={() => { window.history.pushState({}, "", "/hrms/register"); setActiveView("hrms-register"); }}
                      onBack={() => { window.history.pushState({}, "", "/"); setActiveView("home"); }}
                    />
                  </Suspense>
                ) : activeView === "hrms-register" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <HrmsRegisterLazy
                      onBack={() => { window.history.pushState({}, "", "/hrms"); setActiveView("hrms"); }}
                      onSuccess={(workspaceUser) => { setHrmsUser(workspaceUser); window.history.pushState({}, "", "/hrms/dashboard"); setActiveView("hrms-dashboard"); }}
                    />
                  </Suspense>
                ) : activeView === "hrms-login" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <HrmsLoginLazy
                      onBack={() => { window.history.pushState({}, "", "/hrms"); setActiveView("hrms"); }}
                      onSuccess={(workspaceUser) => { setHrmsUser(workspaceUser); window.history.pushState({}, "", "/hrms/dashboard"); setActiveView("hrms-dashboard"); }}
                    />
                  </Suspense>
                ) : activeView === "hrms-dashboard" ? (
                  hrmsUser ? (
                    <Suspense fallback={<GeneralLoading />}>
                      <HrmsCompanyDashboardLazy user={hrmsUser} onLogout={handleLogout} />
                    </Suspense>
                  ) : (
                    <Suspense fallback={<GeneralLoading />}>
                      <HrmsLoginLazy
                        onBack={() => { window.history.pushState({}, "", "/hrms"); setActiveView("hrms"); }}
                        onSuccess={(workspaceUser) => { setHrmsUser(workspaceUser); setActiveView("hrms-dashboard"); }}
                      />
                    </Suspense>
                  )
                ) : activeView === "privacy-policy" ? (
                  <div className="min-h-[80vh] flex items-center justify-center p-4">
                    <LegalModal docType="privacy" onClose={() => { setActiveView("home"); window.history.pushState({}, "", "/"); }} />
                  </div>
                ) : activeView === "terms" ? (
                  <div className="min-h-[80vh] flex items-center justify-center p-4">
                    <LegalModal docType="terms" onClose={() => { setActiveView("home"); window.history.pushState({}, "", "/"); }} />
                  </div>
                ) : activeView === "about" ? (
                  <div className="min-h-[80vh] flex items-center justify-center p-4">
                    <Suspense fallback={<GeneralLoading />}>
                      <CompanySectionLazy pageType="about" onClose={() => { setActiveView("home"); window.history.pushState({}, "", "/"); }} />
                    </Suspense>
                  </div>
                ) : activeView === "contact" ? (
                  <div className="min-h-[80vh] flex items-center justify-center p-4">
                    <Suspense fallback={<GeneralLoading />}>
                      <CompanySectionLazy pageType="contact" onClose={() => { setActiveView("home"); window.history.pushState({}, "", "/"); }} />
                    </Suspense>
                  </div>
                ) : (activeView === "home" || activeView === "how-it-works") ? (
                  <LandingPage
                    onGetStarted={() => {
                      if (user) {
                        setActiveView("pre-launch-profile");
                      } else {
                        setActiveView("candidate-register");
                      }
                    }}
                    setActiveView={setActiveView}
                    onOpenCompanyPage={openCompanyPage}
                    onSelectJob={(jobId) => setActiveView(`job-details-${jobId}`)}
                    onOpenAuth={(mode, role) => {
                      setAuthRole(role);
                      setAuthMode(mode);
                    }}
                    user={user}
                  />
                ) : (activeView === "public-jobs" || activeView === "jobs") ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <PublicJobOpeningsLazy
                      onSelectJob={(jobId) => setActiveView(`job-details-${jobId}`)}
                      onOpenAuth={(mode) => setAuthMode(mode)}
                      onOpenResumeUpload={() => setActiveView("resume-onboarding")}
                      user={user}
                      setActiveView={setActiveView}
                    />
                  </Suspense>
                ) : (activeView === "unified-login" || activeView === "login") ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <UnifiedLoginLazy
                      onSuccess={(profile) => {
                        handleAuthSuccess(profile);
                      }}
                      onSwitchToRegister={() => setActiveView("candidate-register")}
                      onClose={() => setActiveView("home")}
                    />
                  </Suspense>
                ) : activeView === "candidate-login" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <CandidatePreLaunchLoginLazy
                      onLoginSuccess={(profile) => {
                        setUser(profile);
                        setActiveView("pre-launch-profile");
                      }}
                      onNavigateToRegister={() => setActiveView("candidate-register")}
                    />
                  </Suspense>
                ) : activeView === "candidate-register" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <CandidateRegisterLazy
                      initialJobId={new URLSearchParams(window.location.search).get("jobId") || undefined}
                      onRegisterSuccess={(profile) => {
                        setUser(profile);
                        const jId = new URLSearchParams(window.location.search).get("jobId");
                        if (jId) {
                          setActiveView(`job-details-${jId}`);
                        } else {
                          setActiveView("pre-launch-profile");
                        }
                      }}
                      onNavigateToLogin={() => setActiveView("candidate-login")}
                    />
                  </Suspense>
                ) : activeView === "pre-launch-profile" ? (
                  <CandidatePreLaunchGuard
                    user={user}
                    onNavigateToLogin={() => setActiveView("candidate-login")}
                    onUserVerified={(verifiedProfile) => setUser(verifiedProfile)}
                  >
                    <Suspense fallback={<GeneralLoading />}>
                      <CandidatePreLaunchProfileLazy
                        user={user}
                        onEditProfile={() => setActiveView("resume-onboarding")}
                      />
                    </Suspense>
                  </CandidatePreLaunchGuard>
                ) : activeView === "portal-login" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <PortalSelectionLazy
                      onSelect={(role) => {
                        setPortalLoginRole(role);
                        window.history.pushState({}, "", `/${role}/login`);
                        setActiveView("portal-role-login");
                      }}
                      onBack={() => { window.history.pushState({}, "", "/"); setActiveView("home"); }}
                    />
                  </Suspense>
                ) : activeView === "portal-role-login" && portalLoginRole ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <PortalLoginLazy
                      role={portalLoginRole}
                      onBack={() => { window.history.pushState({}, "", "/portal-login"); setActiveView("portal-login"); }}
                      onSuccess={(profile, targetPath) => {
                        setUser(profile);
                        window.history.pushState({}, "", targetPath);
                        const role = normalizeRole(profile.role);
                        if (isAdminRole(role)) setActiveView("admin-dashboard");
                        else if (role === "recruiter") setActiveView("internal-recruiter");
                        else if (role === "consultancy") setActiveView("internal-consultancy");
                      }}
                    />
                  </Suspense>
                ) : activeView === "internal-login" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <InternalPlatformLoginLazy
                      expectedRole={internalLoginRole}
                      onAuthorizedSuccess={(profile, targetRoute) => {
                        setUser(profile);
                        if (targetRoute === "/admin/dashboard") setActiveView("admin-dashboard");
                        else if (targetRoute === "/internal/employer") setActiveView("internal-employer");
                        else if (targetRoute === "/internal/recruiter") setActiveView("internal-recruiter");
                        else if (targetRoute === "/internal/consultancy") setActiveView("internal-consultancy");
                        else setActiveView("internal-candidate");
                      }}
                      onCandidateRedirect={() => setActiveView("pre-launch-profile")}
                    />
                  </Suspense>
                ) : activeView === "admin-login" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <AdminLoginLazy
                      onAdminLoginSuccess={(profile) => {
                        setUser(profile);
                        setActiveView("admin-dashboard");
                      }}
                    />
                  </Suspense>
                ) : activeView === "admin-dashboard" ? (
                  <RoleBasedGuard
                    user={user}
                    allowedRoles={["admin", "super_admin"]}
                    fallbackView="admin-login"
                    setActiveView={setActiveView}
                  >
                    <AdminGuard
                      user={user}
                      onNavigateToAdminLogin={() => setActiveView("admin-login")}
                    >
                      <ErrorBoundary componentName="AdminDashboard" onLogout={handleLogout}>
                        <Suspense fallback={<DashboardSkeleton />}>
                          <AdminDashboard
                            userId={user?.uid}
                            userName={user?.name}
                          />
                        </Suspense>
                      </ErrorBoundary>
                    </AdminGuard>
                  </RoleBasedGuard>
                ) : activeView === "internal-candidate" ? (
                  <RoleBasedGuard
                    user={user}
                    allowedRoles={["candidate", "admin", "super_admin"]}
                    fallbackView="home"
                    setActiveView={setActiveView}
                  >
                    <InternalAccessGuard
                      user={user}
                      onCandidateRedirect={() => setActiveView("pre-launch-profile")}
                      onNavigateToInternalLogin={() => setActiveView("internal-login")}
                    >
                      <Suspense fallback={<DashboardSkeleton />}>
                        <CandidateDashboard
                          userId={user?.uid || ""}
                          userName={user?.name || "Candidate"}
                          userEmail={user?.email}
                          onResumeUploadSuccess={() => {}}
                          onFindJobsClick={() => setActiveView("home")}
                          onNavigateToOnboarding={() => setActiveView("resume-onboarding")}
                        />
                      </Suspense>
                    </InternalAccessGuard>
                  </RoleBasedGuard>
                ) : activeView === "internal-employer" ? (
                  <RoleBasedGuard
                    user={user}
                    allowedRoles={["employer", "admin", "super_admin"]}
                    fallbackView="home"
                    setActiveView={setActiveView}
                  >
                    <InternalAccessGuard
                      user={user}
                      onCandidateRedirect={() => setActiveView("pre-launch-profile")}
                      onNavigateToInternalLogin={() => setActiveView("internal-login")}
                    >
                      <Suspense fallback={<DashboardSkeleton />}>
                        <EmployerDashboard
                          userId={user?.uid || ""}
                          userName={user?.name}
                          companyName={user?.name || "Company"}
                          onLogout={handleLogout}
                        />
                      </Suspense>
                    </InternalAccessGuard>
                  </RoleBasedGuard>
                ) : activeView === "internal-recruiter" ? (
                  <RoleBasedGuard
                    user={user}
                    allowedRoles={["recruiter", "admin", "super_admin"]}
                    fallbackView="home"
                    setActiveView={setActiveView}
                  >
                    <InternalAccessGuard
                      user={user}
                      onCandidateRedirect={() => setActiveView("pre-launch-profile")}
                      onNavigateToInternalLogin={() => setActiveView("internal-login")}
                    >
                      <Suspense fallback={<DashboardSkeleton />}>
                        <RecruiterDashboard
                          userId={user?.uid || ""}
                          userName={user?.name}
                          onLogout={handleLogout}
                        />
                      </Suspense>
                    </InternalAccessGuard>
                  </RoleBasedGuard>
                ) : activeView === "internal-consultancy" ? (
                  <RoleBasedGuard
                    user={user}
                    allowedRoles={["consultancy", "admin", "super_admin"]}
                    fallbackView="home"
                    setActiveView={setActiveView}
                  >
                    <InternalAccessGuard
                      user={user}
                      onCandidateRedirect={() => setActiveView("pre-launch-profile")}
                      onNavigateToInternalLogin={() => setActiveView("internal-login")}
                    >
                      <Suspense fallback={<DashboardSkeleton />}>
                        <ConsultancyDashboard
                          userId={user?.uid || ""}
                          consultancyName={user?.name || "Consultancy"}
                        />
                      </Suspense>
                    </InternalAccessGuard>
                  </RoleBasedGuard>
                ) : activeView.startsWith("job-details-") ? (
                  <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
                    <Suspense fallback={<GeneralLoading />}>
                      <JobDetailsLazy
                        jobId={activeView.replace("job-details-", "")}
                        userId={user?.uid || ""}
                        userName={user?.name || "Guest Candidate"}
                        profile={user}
                        onBack={() => setActiveView("home")}
                        onSelectSimilarJob={(simId) => setActiveView(`job-details-${simId}`)}
                      />
                    </Suspense>
                  </div>
                ) : activeView === "resume-onboarding" ? (
                  <Suspense fallback={<GeneralLoading />}>
                    <ResumeOnboardingLazy
                      user={user}
                      setUser={setUser}
                      setActiveView={setActiveView}
                    />
                  </Suspense>
                ) : activeView === "notifications" ? (
                  <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
                    {user ? (
                      <Suspense fallback={<GeneralLoading />}>
                        <NotificationCenterViewLazy 
                          userId={user.uid} 
                          userRole={user.role} 
                          userName={user.name} 
                        />
                      </Suspense>
                    ) : (
                      <div className="text-center text-gray-400 py-12 font-mono">Please log in to configure communication endpoints.</div>
                    )}
                  </div>
                ) : (
                  <div id="dashboard-render-container">
                    <Suspense fallback={<DashboardSkeleton />}>
                      {renderDashboardByRole()}
                    </Suspense>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </ErrorBoundary>
      </main>

      {["home", "how-it-works", "jobs", "public-jobs"].includes(activeView) && <PublicFooter />}

      {/* Auth Overlay Modal */}
      {authMode && (
        <Suspense fallback={null}>
          <AuthModalLazy
            initialMode={authMode}
            initialRole={authRole}
            onClose={() => {
              setAuthMode(null);
              setAuthRole(undefined);
            }}
            onAuthSuccess={handleAuthSuccess}
          />
        </Suspense>
      )}

      {/* Cookie Consent Banner */}
      <CookieConsent />

      {activeCompanyPage && UNPUBLISHED_SECTIONS[activeCompanyPage] && (
        <UnpublishedSection
          title={UNPUBLISHED_SECTIONS[activeCompanyPage]}
          onClose={() => setActiveCompanyPage(null)}
          onBrowseJobs={() => {
            setActiveCompanyPage(null);
            window.history.pushState({}, "", "/jobs");
            setActiveView("public-jobs");
          }}
        />
      )}

      {activeCompanyPage && !UNPUBLISHED_SECTIONS[activeCompanyPage] && (
        <Suspense fallback={null}>
          <CompanySectionLazy
            pageType={activeCompanyPage}
            onClose={() => setActiveCompanyPage(null)}
          />
        </Suspense>
      )}

      {/* AI Assistant is isolated from job browsing/apply; disabling it cannot block candidate actions. */}
      {assistantEnabled && (showChatbot ? (
        <Suspense fallback={null}>
          <GlobalChatbotLazy user={user} />
        </Suspense>
      ) : (
        <button
          onClick={() => setShowChatbot(true)}
          className="fixed bottom-6 right-6 z-50 p-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-full shadow-2xl hover:scale-105 transition-all flex items-center gap-2 cursor-pointer border border-indigo-400/30 font-medium text-xs shadow-indigo-500/25"
          title="Open AI Career Assistant"
        >
          <Bot className="w-5 h-5 text-indigo-200 animate-pulse" />
          <span className="hidden sm:inline">AI Assistant</span>
        </button>
      ))}
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <GlobalMarketplaceProvider>
        <ToastProvider>
          <MainAppContent />
          <CandidateConversionDock />
          <OfficialContactDock />
        </ToastProvider>
      </GlobalMarketplaceProvider>
    </LanguageProvider>
  );
}
