import React, { useEffect, useRef } from "react";
import { ArrowUpRight, BriefcaseBusiness, Building2, Search, Sparkles, UsersRound } from "lucide-react";
import "./RoleScrollDeck.css";

type SignupRole = "candidate" | "recruiter" | "consultancy" | "employer";

interface Props {
  onOpenAuth?: (mode: "signin" | "signup", role?: SignupRole) => void;
  onGetStarted: () => void;
}

const roles = [
  {
    role: "candidate" as const,
    eyebrow: "For job seekers",
    title: "Build your next career move.",
    description: "Create your profile, discover relevant openings and apply with confidence.",
    action: "Create candidate profile",
    icon: Search,
    visual: "candidate",
    number: "01",
  },
  {
    role: "recruiter" as const,
    eyebrow: "For independent recruiters",
    title: "Turn talent into opportunity.",
    description: "Manage your recruitment workflow and connect the right people with the right roles.",
    action: "Join as recruiter",
    icon: UsersRound,
    visual: "recruiter",
    number: "02",
  },
  {
    role: "consultancy" as const,
    eyebrow: "For recruitment agencies",
    title: "Grow your hiring business.",
    description: "Build your consultancy presence and manage candidate pipelines in one place.",
    action: "Register consultancy",
    icon: Building2,
    visual: "consultancy",
    number: "03",
  },
  {
    role: "employer" as const,
    eyebrow: "For companies",
    title: "Find people who move you forward.",
    description: "Create an employer profile and bring your hiring needs to a focused talent network.",
    action: "Start hiring",
    icon: BriefcaseBusiness,
    visual: "employer",
    number: "04",
  },
];

export default function RoleScrollDeck({ onOpenAuth, onGetStarted }: Props) {
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const deck = section.querySelector<HTMLElement>(".aijobs-role-deck");
    const meter = section.querySelector<HTMLElement>(".aijobs-role-meter-fill");
    const cards = deck ? Array.from(deck.querySelectorAll<HTMLElement>(".aijobs-role-card")) : [];
    if (!deck || !meter || cards.length < 2) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const shortScreen = window.matchMedia("(max-height: 520px)");
    let flow = false;
    let frame = 0;

    const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
    const travel = () => Math.max(1, section.offsetHeight - window.innerHeight);

    const update = () => {
      frame = 0;
      if (!flow || reduceMotion.matches) return;
      const progress = clamp(-section.getBoundingClientRect().top / travel());
      const position = progress * (cards.length - 1);
      const step = Math.min(350, cards[0].offsetWidth * 0.98);

      cards.forEach((card, index) => {
        const distance = index - position;
        const far = Math.abs(distance);
        const horizontal = distance * step;
        const depth = -far * 235;
        const rotation = -clamp(distance, -1, 1) * 34;
        card.style.transform = `translate(-50%, -50%) translate3d(${horizontal.toFixed(1)}px, 0, ${depth.toFixed(1)}px) rotateY(${rotation.toFixed(1)}deg)`;
        card.style.opacity = String(clamp(1 - Math.max(0, far - 0.55) * 0.42));
        card.style.visibility = far > 3 ? "hidden" : "visible";
        card.style.zIndex = String(100 - Math.round(far * 10));
        card.setAttribute("aria-hidden", far > 1.15 ? "true" : "false");
      });
      meter.style.transform = `scaleX(${progress.toFixed(3)})`;
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const setMode = () => {
      flow = !reduceMotion.matches && !shortScreen.matches && window.innerWidth > 760;
      section.classList.toggle("is-flow", flow);
      if (!flow) {
        cards.forEach((card) => {
          card.removeAttribute("style");
          card.removeAttribute("aria-hidden");
        });
        meter.style.transform = "scaleX(0)";
      }
      schedule();
    };

    const onFocus = (event: FocusEvent) => {
      if (!flow || !(event.target instanceof HTMLElement)) return;
      const card = event.target.closest<HTMLElement>(".aijobs-role-card");
      const index = card ? cards.indexOf(card) : -1;
      if (index < 0) return;
      const top = section.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + (index / (cards.length - 1)) * travel(), behavior: "auto" });
    };

    section.addEventListener("focusin", onFocus);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", setMode);
    reduceMotion.addEventListener("change", setMode);
    shortScreen.addEventListener("change", setMode);
    setMode();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      section.removeEventListener("focusin", onFocus);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", setMode);
      reduceMotion.removeEventListener("change", setMode);
      shortScreen.removeEventListener("change", setMode);
    };
  }, []);

  const openRole = (role: SignupRole) => {
    if (onOpenAuth) onOpenAuth("signup", role);
    else onGetStarted();
  };

  return (
    <section ref={sectionRef} className="aijobs-role-scroll" aria-labelledby="aijobs-role-title">
      <div className="aijobs-role-stage">
        <div className="aijobs-role-heading">
          <span className="aijobs-role-kicker"><Sparkles size={14} /> ONE PLATFORM. FOUR PATHS.</span>
          <h2 id="aijobs-role-title">Choose how you want to move forward.</h2>
          <p>Scroll to explore the AIJOBS experience built around your role.</p>
        </div>

        <div className="aijobs-role-deck" aria-label="Choose your AIJOBS account type">
          {roles.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.role}
                type="button"
                className={`aijobs-role-card aijobs-role-card--${item.visual}`}
                onClick={() => openRole(item.role)}
                aria-label={`${item.action}: ${item.title}`}
              >
                <span className="aijobs-role-card-top">
                  <span className="aijobs-role-number">{item.number} / 04</span>
                  <span className="aijobs-role-icon"><Icon size={27} strokeWidth={1.7} /></span>
                </span>
                <span className="aijobs-role-art" aria-hidden="true">
                  <span className="aijobs-role-orbit aijobs-role-orbit--one" />
                  <span className="aijobs-role-orbit aijobs-role-orbit--two" />
                  <span className="aijobs-role-art-core"><Icon size={58} strokeWidth={1.15} /></span>
                  <span className="aijobs-role-art-spark aijobs-role-art-spark--one" />
                  <span className="aijobs-role-art-spark aijobs-role-art-spark--two" />
                </span>
                <span className="aijobs-role-copy">
                  <span className="aijobs-role-eyebrow">{item.eyebrow}</span>
                  <span className="aijobs-role-title">{item.title}</span>
                  <span className="aijobs-role-description">{item.description}</span>
                  <span className="aijobs-role-action">{item.action}<ArrowUpRight size={17} /></span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="aijobs-role-meter" aria-hidden="true"><span className="aijobs-role-meter-fill" /></div>
        <p className="aijobs-role-scroll-hint">KEEP SCROLLING <span>↓</span></p>
      </div>
    </section>
  );
}
