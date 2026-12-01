"use client";

import { useEffect } from "react";
import { onFirework, playFirework, silence } from "../lib/sfx";

/** Plays the roof's fireworks while sound is on (and has started on a gesture). */
export function useFireworkSound(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const off = onFirework(playFirework);
    return () => {
      off();
      silence();
    };
  }, [on]);
}
