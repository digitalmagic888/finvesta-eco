"use client";

import { useLayoutEffect, useRef, useState } from "react";
import AgreementTerms from "./AgreementTerms";

// Change the version when the terms change so earlier acceptance cannot carry over.
const agreementKey = "finvesta-ecosystem-agreement-v2";

export default function AgreementDisclaimer({ children }) {
  const [accepted, setAccepted] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const dialog = useRef(null);
  const terms = useRef(null);

  useLayoutEffect(() => {
    try {
      setAccepted(window.localStorage.getItem(agreementKey) === "accepted");
    } catch {
      setAccepted(false);
    }
  }, []);

  useLayoutEffect(() => {
    if (accepted !== false) return;
    const sheet = dialog.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheet.showModal();
    terms.current?.focus({ preventScroll: true });
    // showModal can scroll the heading out of view in the single-scroll layout.
    sheet.scrollTop = 0;
    return () => {
      sheet.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [accepted]);

  if (accepted === null) return <span hidden className="terms-pending" />;
  if (accepted) return children;

  function acceptAgreement() {
    if (!acknowledged) return;
    try {
      window.localStorage.setItem(agreementKey, "accepted");
    } catch {
      // The current visit can continue when browser storage is unavailable.
    }
    setAccepted(true);
  }

  return (
    <dialog ref={dialog} className="terms-sheet" aria-labelledby="agreement-title" closedBy="none"
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => { if (event.key === "Escape") event.preventDefault(); }}>
      {/* Label from the wrapper so Orca keeps the heading in continuous reading order. */}
      <header id="agreement-title" className="terms-heading">
        <h2><span>FINVESTA Ecosystem —</span> Risk Disclosure and User Acknowledgment</h2>
      </header>
      <div ref={terms} className="terms-copy" role="region" aria-labelledby="agreement-title" aria-describedby="agreement-risk" tabIndex={0}>
        <AgreementTerms />
      </div>
      <footer className="terms-actions">
        <label>
          <input type="checkbox" aria-required="true" autoComplete="off" checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)} />
          <strong>I have read, understood and accept the risks described above.</strong>
        </label>
        <button type="button" disabled={!acknowledged} onClick={acceptAgreement}>I Understand and Accept</button>
        <a href="about:blank" onClick={() => setAcknowledged(false)}>Decline and Exit</a>
      </footer>
    </dialog>
  );
}
