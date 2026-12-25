const LINKS = [
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy-policy", label: "Privacy" },
];

export default function PublicFooter() {
  return (
    <footer id="site-footer" className="relative z-10 border-t border-white/10 bg-slate-950 px-4 pt-8 pb-32 sm:pb-24 text-center text-slate-300">
      <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm font-semibold">
        {LINKS.map((link) => (
          <a key={link.href} href={link.href} className="py-1 hover:text-cyan-400">
            {link.label}
          </a>
        ))}
      </nav>
      <p className="mt-4 text-xs text-slate-500">&copy; {new Date().getFullYear()} AIJOBS. All rights reserved.</p>
    </footer>
  );
}
