import type { Config } from "tailwindcss";

// Design tokens ported from the UI/UX prototype (boarding-pass / departures-board system)
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#12203B",
        "ink-2": "#1C2E52",
        paper: "#FAFAF8",
        muted: "#F1F0EA",
        line: "#DEDBD0",
        "line-2": "#C9C6B8",
        gold: "#F0A202",
        "gold-deep": "#8F5C00",
        teal: "#0F766E",
        "teal-light": "#5FD3B5",
        coral: "#D6483F",
      },
      fontFamily: {
        display: ["var(--font-display)", "sans-serif"],
        body: ["var(--font-body)", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      borderRadius: {
        card: "14px",
        pill: "100px",
      },
      keyframes: {
        pulse2: { "0%,100%": { opacity: "1" }, "50%": { opacity: ".45" } },
        "loading-bar": { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(300%)" } },
      },
      animation: {
        pulse2: "pulse2 2.2s ease-in-out infinite",
        "loading-bar": "loading-bar 1.1s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
