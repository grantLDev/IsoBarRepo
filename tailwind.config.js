/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink:      { DEFAULT: "#0B0E1A", 2: "#111524", 3: "#181D30", 4: "#222840" },
        vellum:   { DEFAULT: "#E8E4D8", dim: "#9E9C93" },
        faint:    "#5C6177",
        amber:    { DEFAULT: "#F2A93B", soft: "rgba(242,169,59,0.12)" },
        azure:    { DEFAULT: "#6FA6FF", soft: "rgba(111,166,255,0.12)" },
        sage:     "#7FBF9A",
        brick:    "#D9594C",
        rule:     "rgba(196,212,255,0.10)",
        rule2:    "rgba(196,212,255,0.20)",
      },
      fontFamily: {
        sans: ["Archivo", "system-ui", "sans-serif"],
        mono: ["'IBM Plex Mono'", "ui-monospace", "monospace"],
      },
      borderRadius: { DEFAULT: "4px", sm: "3px", md: "4px", lg: "4px", none: "0" },
      maxWidth: { shell: "1200px" },
      spacing: { 18: "4.5rem", 30: "7.5rem" },
    },
  },
  plugins: [],
};
