"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export default function MobileMenu({ nav }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const trigger = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector("a")?.focus();

    const dismissOutside = (event) => {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 701px)");
    const dismissAtDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    desktop.addEventListener("change", dismissAtDesktop);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      desktop.removeEventListener("change", dismissAtDesktop);
    };
  }, [open]);

  return (
    <div className="shell-menu" ref={wrapper}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}>
      <button ref={trigger} className="shell-menu-toggle" type="button" aria-label={open ? "Close navigation" : "Open navigation"}
        aria-controls="mobile-navigation" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
      </button>
      <nav ref={panel} id="mobile-navigation" className="shell-menu-panel" aria-label="Mobile navigation" hidden={!open}>
        {nav.map(({ label, href }) => (
          <a key={href} href={href} onClick={() => setOpen(false)}>{label}</a>
        ))}
      </nav>
    </div>
  );
}
