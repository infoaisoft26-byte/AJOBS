import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("form"), submit = $<HTMLButtonElement>("submit"), status = $<HTMLDivElement>("status");
const fields = ["name", "email", "mobile", "password", "confirm", "terms"] as const;
type Field = (typeof fields)[number];

const role = () => new FormData(form).get("role") as "candidate" | "recruiter";
const loginUrl = () => `https://aijobs1.in/${role() === "recruiter" ? "recruiter/login" : "candidate-login"}`;

/** Indian mobiles are stored as +91XXXXXXXXXX; other numbers need a country code. */
function normalizeMobile(raw: string) {
  const s = raw.replace(/[\s().-]/g, "");
  const india = s.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  if (india) return /^(\d)\1{9}$/.test(india[1]) ? null : `+91${india[1]}`;
  return /^\+(?!91)[1-9]\d{7,14}$/.test(s) ? s : null;
}

function check(f: Field): string {
  const v = $(f).value;
  switch (f) {
    case "name": return v.trim().length < 2 ? "Enter your full name." : "";
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "" : "Enter a valid email address.";
    case "mobile": return normalizeMobile(v) ? "" : "Enter a valid 10-digit mobile number, or include your country code.";
    case "password": return v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v) ? "" : "Use 8+ characters with a letter and a number.";
    case "confirm": return v && v === $("password").value ? "" : "Passwords do not match.";
    case "terms": return $("terms").checked ? "" : "Please accept the Terms and Conditions.";
  }
}
function show(f: Field) {
  const err = check(f);
  $(`${f}-error`).textContent = err;
  $(f).setAttribute("aria-invalid", String(!!err));
  $(f).setAttribute("aria-errormessage", `${f}-error`);
  return !err;
}
function say(kind: "error" | "success", text: string, link?: [string, string]) {
  status.hidden = false;
  status.className = `msg ${kind}`;
  status.textContent = text + " ";
  if (link) {
    const a = document.createElement("a");
    [a.textContent, a.href] = link;
    status.append(a);
  }
  status.scrollIntoView({ block: "nearest" });
}

for (const f of fields) {
  $(f).addEventListener("blur", () => { if ($(f).value && f !== "terms") show(f); });
  $(f).addEventListener("input", () => { if ($(f).getAttribute("aria-invalid") === "true") show(f); });
}

$<HTMLButtonElement>("toggle").addEventListener("click", (e) => {
  const reveal = $("password").type === "password";
  $("password").type = $("confirm").type = reveal ? "text" : "password";
  const b = e.currentTarget as HTMLButtonElement;
  b.textContent = reveal ? "Hide" : "Show";
  b.setAttribute("aria-pressed", String(reveal));
});

function syncRole() {
  const recruiter = role() === "recruiter";
  $<HTMLAnchorElement>("login").href = loginUrl();
  $("pitch-title").textContent = recruiter ? "Hire with one AIJOBS account." : "Your next role starts with one account.";
  $("pitch-body").textContent = recruiter
    ? "Recruiter accounts are reviewed before full access is enabled."
    : "Register once and use the same login across AIJOBS.";
}
if (new URLSearchParams(location.search).get("role") === "recruiter")
  (form.querySelector('[value="recruiter"]') as HTMLInputElement).checked = true;
form.addEventListener("change", (e) => { if ((e.target as HTMLInputElement).name === "role") syncRole(); });
syncRole();

// Firebase loads after the form is on screen.
const backend = import("./register");
backend.then(() => (submit.disabled = false), () => say("error", "Couldn't load registration. Check your connection and refresh."));

const AUTH_ERRORS: Record<string, string> = {
  "auth/email-already-in-use": "This email is already registered. Please log in instead.",
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/weak-password": "That password is too weak. Choose a stronger one.",
  "auth/network-request-failed": "Network error. Check your internet connection and try again.",
  "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
  "auth/operation-not-allowed": "Email registration is currently turned off. Please contact AIJOBS support.",
};

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (submit.disabled) return;
  status.hidden = true;
  const bad = fields.filter((f) => !show(f));
  if (bad.length) return $(bad[0]).focus();
  submit.disabled = true;
  submit.classList.add("busy");
  submit.textContent = "Creating account…";
  const { register, onMainSite, FriendlyError } = await backend;
  try {
    await register({
      name: $("name").value.trim(), email: $("email").value.trim().toLowerCase(),
      mobile: normalizeMobile($("mobile").value)!, password: $("password").value, role: role(),
    });
    submit.classList.remove("busy");
    submit.textContent = "Account created";
    const review = role() === "recruiter" ? " Recruiter accounts need approval; check your email to verify your address." : "";
    if (onMainSite) say("success", `Account created and you're signed in.${review} Taking you to AIJOBS…`);
    else say("success", `Account created.${review} Sign in once on AIJOBS with the same email and password.`, ["Sign in now", loginUrl()]);
    setTimeout(() => location.assign("https://aijobs1.in"), onMainSite ? 1800 : 6000);
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    say("error",
      err instanceof FriendlyError ? err.message : AUTH_ERRORS[code] ?? "Registration could not be completed. Please try again.",
      code === "auth/email-already-in-use" ? ["Go to login", loginUrl()] : undefined);
    submit.disabled = false;
    submit.classList.remove("busy");
    submit.textContent = "Create Account";
  }
});
