"use client";

import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const sessionKey = "finvesta-flash-lending-exit-intent-v1";

export default function ExitIntentPopup() {
  const [open, setOpen] = useState(false);
  const dialog = useRef(null);
  const closeButton = useRef(null);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(sessionKey)) return;
    } catch {
      return;
    }

    let armed = false;
    const armTimer = window.setTimeout(() => { armed = true; }, 4000);
    const handleExit = (event) => {
      if (!armed || event.clientY > 8 || event.relatedTarget) return;
      try {
        if (window.localStorage.getItem("finvesta-ecosystem-agreement-v1") !== "accepted") return;
        window.sessionStorage.setItem(sessionKey, "shown");
      } catch {
        return;
      }
      armed = false;
      setOpen(true);
    };

    document.addEventListener("mouseout", handleExit);
    return () => {
      window.clearTimeout(armTimer);
      document.removeEventListener("mouseout", handleExit);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const sheet = dialog.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheet.showModal();
    closeButton.current?.focus();
    return () => {
      sheet.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog ref={dialog} className="guide-sheet" aria-labelledby="guide-title" aria-describedby="guide-summary"
      onCancel={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div className="guide-content">
        <span className="guide-protocol">pNAS · USDC vault</span>
        <button ref={closeButton} type="button" className="guide-close" aria-label="Close guide preview" onClick={() => setOpen(false)}>
          <X size={19} aria-hidden="true" />
        </button>
        <h2 id="guide-title">Read the flash lending guide</h2>
        <p id="guide-summary">Follow a USDC loan from the vault to the borrower and back in the same transaction. The guide covers vault fees, repayment checks and satellite vaults.</p>
        <div className="guide-actions">
          <a href="/flash-lending-docs/">Open guide <ArrowRight size={16} aria-hidden="true" /></a>
          <button type="button" onClick={() => setOpen(false)}>Continue browsing</button>
        </div>
      </div>
    </dialog>
  );
}
