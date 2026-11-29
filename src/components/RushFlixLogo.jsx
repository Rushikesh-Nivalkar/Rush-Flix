import { motion, useReducedMotion } from "motion/react";
import markUrl from "../assets/brand/rushflix-mark.png";
import wordUrl from "../assets/brand/rushflix-wordmark.png";

// Brand assets: projects/rush-flix-website/brand/ (source images + build_assets.py).
// mark = glowing screen symbol, word = "RUSH FLIX" lettering cut from the lockup.
const SIZES = {
  sm: { mark: 30, word: 14, gap: 10 },
  md: { mark: 46, word: 21, gap: 14 },
  lg: { mark: 64, word: 29, gap: 18 },
};

export default function RushFlixLogo({ size = "md", animate = true }) {
  const prefersReduced = useReducedMotion();
  const storageReduced = typeof localStorage !== "undefined"
    && localStorage.getItem("rushflix_reduceAnimations") === "true";
  const skip = !animate || prefersReduced || storageReduced;

  const { mark, word, gap } = SIZES[size] || SIZES.md;
  const ease = [0.16, 1, 0.3, 1];

  const markMotion = skip ? {} : {
    initial: { opacity: 0, scale: 0.82 },
    animate: { opacity: 1, scale: 1 },
    transition: { duration: 0.35, ease },
  };
  const wordMotion = skip ? {} : {
    initial: { opacity: 0, x: -6 },
    animate: { opacity: 1, x: 0 },
    transition: { delay: 0.14, duration: 0.3, ease },
  };

  return (
    <div
      style={{ display: "flex", alignItems: "center", gap, userSelect: "none" }}
      role="img"
      aria-label="Rush Flix"
    >
      <motion.img src={markUrl} alt="" draggable={false}
        style={{ height: mark, width: "auto", display: "block" }} {...markMotion} />
      <motion.img src={wordUrl} alt="" draggable={false}
        style={{ height: word, width: "auto", display: "block" }} {...wordMotion} />
    </div>
  );
}
