"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";

export default function HeroPress() {
  const [playing, setPlaying] = useState(null);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyPreference = () => setPlaying(!preference.matches);
    applyPreference();
    preference.addEventListener("change", applyPreference);
    return () => preference.removeEventListener("change", applyPreference);
  }, []);

  const extension = playing ? "gif" : "webp";
  return (
    <figure className="press-hero-figure">
      <picture id="reward-press-art">
        <source media="(max-width: 600px)" srcSet={`/assets/press/reward-press-540.${extension}`} />
        <img src={`/assets/press/reward-press-960.${extension}`} width="960" height="640" fetchPriority="high"
          alt="A jade and brass printer dispenses coins labeled eUSDC, pDAI and PLS into its tray." />
      </picture>
      <figcaption>
        <span>eUSDC, pDAI and PLS rewards</span>
        {playing !== null && (
          <button type="button" aria-controls="reward-press-art" onClick={() => setPlaying(!playing)}>
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {playing ? "Pause animation" : "Play animation"}
          </button>
        )}
      </figcaption>
    </figure>
  );
}
