"use client";

import { useEffect, useRef, useState } from "react";
import AgreementTerms from "./AgreementTerms";

// Change the version when the terms change so earlier acceptance cannot carry over.
const agreementKey = "finvesta-ecosystem-agreement-v2";

export default function AgreementDisclaimer({ children }) {
  const [accepted, setAccepted] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const dialog = useRef(null);
  const terms = useRef(null);

  useEffect(() => {
    try {
      setAccepted(window.localStorage.getItem(agreementKey) === "accepted");
    } catch {
      setAccepted(false);
    }
  }, []);

  useEffect(() => {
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

  if (accepted === null) return null;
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
      <header className="terms-heading">
        <h2 id="agreement-title"><span>FINVESTA Ecosystem —</span> Risk Disclosure and User Acknowledgment</h2>
      </header>
      <div ref={terms} className="terms-copy" role="region" aria-labelledby="agreement-title" tabIndex={0}>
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
