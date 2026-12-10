(() => {
  const tag = "finvesta-rewards";
  if (!window.customElements || customElements.get(tag)) return;

  const dismissKey = "finvesta-rewards-launcher-dismissed";
  // Keep dismissal for this document even when the browser blocks session storage.
  let dismissed = false;
  try {
    dismissed = sessionStorage.getItem(dismissKey) === "1";
  } catch {}

  const art = '<span class="rewards-art" aria-hidden="true"><img src="/assets/rewards/rewards-printer.webp?v=coin-press" width="240" height="163" alt=""></span>';
  const template = document.createElement("template");
  template.innerHTML = `
    <link rel="stylesheet" href="/assets/rewards/rewards.css?v=coin-press">
    <div class="rewards-band">
      <div class="rewards-inner">
        ${art}
        <div class="rewards-copy">
          <slot></slot>
          <span class="rewards-desc">Track printer payouts by wallet.</span>
        </div>
        <span class="rewards-action" aria-hidden="true">Open tracker <span>↗</span></span>
      </div>
    </div>
    <div class="rewards-float" hidden>
      <a class="rewards-launch" aria-label="Open Reward Tracker">${art}<span class="rewards-launch-label">Reward Tracker</span></a>
      <button class="rewards-dismiss" type="button" aria-label="Dismiss Reward Tracker shortcut" title="Dismiss shortcut">×</button>
    </div>`;

  class FinvestaRewards extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).append(template.content.cloneNode(true));
      this.float = this.shadowRoot.querySelector(".rewards-float");
      this.launch = this.shadowRoot.querySelector(".rewards-launch");
      this.slotElement = this.shadowRoot.querySelector("slot");
    }

    connectedCallback() {
      this.shadowRoot.querySelector(".rewards-dismiss").addEventListener("click", this.dismiss);
      this.slotElement.addEventListener("slotchange", this.syncLink);
      this.float.addEventListener("focusin", this.rememberFocus);
      window.addEventListener("pageshow", this.restoreSession);
      this.protectedControls = null;
      this.syncLink();

      if (!dismissed && "IntersectionObserver" in window) {
        this.observer = new IntersectionObserver(([entry]) => {
          this.pastBanner = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
          this.update();
        });
        this.observer.observe(this);
        window.addEventListener("scroll", this.scheduleUpdate, { passive: true });
        window.addEventListener("resize", this.scheduleUpdate);
        document.addEventListener("focusin", this.scheduleUpdate);
      }
    }

    disconnectedCallback() {
      this.observer?.disconnect();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      window.removeEventListener("scroll", this.scheduleUpdate);
      window.removeEventListener("resize", this.scheduleUpdate);
      document.removeEventListener("focusin", this.scheduleUpdate);
      window.removeEventListener("pageshow", this.restoreSession);
      this.float.removeEventListener("focusin", this.rememberFocus);
      this.shadowRoot.querySelector(".rewards-dismiss").removeEventListener("click", this.dismiss);
      this.slotElement.removeEventListener("slotchange", this.syncLink);
      this.float.hidden = true;
      this.pastBanner = false;
    }

    restoreSession = () => {
      try {
        if (sessionStorage.getItem(dismissKey) === "1") dismissed = true;
      } catch {}
      this.update();
    };

    rememberFocus = (event) => {
      if (event.relatedTarget instanceof HTMLElement && !this.float.contains(event.relatedTarget)) {
        this.priorFocus = event.relatedTarget;
      }
    };

    syncLink = () => {
      const source = this.slotElement.assignedElements().find(node => node.matches("a[href]"));
      if (source) {
        this.launch.href = source.href;
        this.launch.target = source.target;
        this.launch.rel = source.rel;
      } else {
        this.launch.removeAttribute("href");
      }
      this.update();
    };

    scheduleUpdate = () => {
      if (this.frame || !this.pastBanner || dismissed) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.update();
      });
    };

    update() {
      this.float.hidden = dismissed || !this.pastBanner || !this.launch.hasAttribute("href");
      if (this.float.hidden) return;

      // Keep the swap button and the wallet controls accessible as the page moves.
      const rect = this.float.getBoundingClientRect();
      if (!rect.width) return;
      this.protectedControls ??= document.querySelectorAll("#walletButton, #swapCta, #swapCtaAside, #betaSwapCta, #betaSwapCtaAside, [data-rewards-clear]");
      for (const control of this.protectedControls) {
        const c = control.getBoundingClientRect();
        if (c.width && c.height && c.left < rect.right && c.right > rect.left && c.top < rect.bottom && c.bottom > rect.top) {
          this.float.hidden = true;
          return;
        }
      }
    }

    dismiss = () => {
      const keyboardDismiss = this.shadowRoot.activeElement?.matches(":focus-visible");
      dismissed = true;
      try {
        sessionStorage.setItem(dismissKey, "1");
      } catch {}
      this.float.hidden = true;
      if (keyboardDismiss && this.priorFocus?.isConnected) {
        this.priorFocus.focus({ preventScroll: true });
      }
    };
  }

  customElements.define(tag, FinvestaRewards);
})();
