// Motion (motion.dev) for kits whose library has none of its own (shadcn, MUI): the same three levels and the same
// entrances as panel-frame-ui's MotionProvider, so `ui.motion` means one thing in every kit. A person who asks their
// system for reduced motion always gets `none`. Copied as is beside such a kit's adapter (src/web/ui/motion.tsx).
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import { createContext, useContext, type ReactNode } from "react";
import type { MotionLevel } from "./contract.ts";

const LevelContext = createContext<MotionLevel>("none");

export function MotionLevelProvider({ level, children }: { level: MotionLevel; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <LevelContext.Provider value={reduced ? "none" : level}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LevelContext.Provider>
  );
}

export function useMotionLevel(): MotionLevel {
  return useContext(LevelContext);
}

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** How an element enters at a level: its starting style and transition, or null for none. */
export function enterMotion(level: MotionLevel, kind: "page" | "panel" | "item", index = 0) {
  if (level === "none") return null;
  const full = level === "full";
  const offset = kind === "panel" ? { scale: full ? 0.96 : 0.99 } : { y: full ? (kind === "page" ? 10 : 6) : 0 };
  return {
    initial: { opacity: 0, ...offset },
    animate: { opacity: 1, y: 0, scale: 1 },
    // Rows after the twelfth arrive together, so a long table never waits on its tail.
    transition: { duration: full ? 0.22 : 0.15, ease: EASE, delay: kind === "item" && full ? Math.min(index, 12) * 0.025 : 0 },
  };
}

/** A page's content, entering again whenever `transitionKey` changes. Enter only: nothing waits on an exit. */
export function MotionPage({ transitionKey, children }: { transitionKey: string; children: ReactNode }) {
  const enter = enterMotion(useMotionLevel(), "page");
  if (!enter) return <div key={transitionKey}>{children}</div>;
  return (
    <motion.div key={transitionKey} {...enter}>
      {children}
    </motion.div>
  );
}

export { motion };
