import type { Config } from "tailwindcss";
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0a0b0f", panel: "#111318", panel2: "#161a21", border: "#232833",
        text: "#e6e9f0", muted: "#8b93a7", accent: "#4f7cff", violet2: "#8b5cf6",
        ok: "#22c55e", warn: "#f59e0b", bad: "#ef4444"
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"], mono: ["JetBrains Mono", "ui-monospace", "monospace"] }
    }
  },
  plugins: []
};
export default config;
