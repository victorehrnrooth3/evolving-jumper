import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#1a1c26",
        panel: "#262a38",
        panelActive: "#343a4e",
        border: "#5a6078",
        borderFocus: "#b4c8ff",
        borderError: "#dc6464",
        text: "#e6e8f0",
        textDim: "#969baa",
        primary: "#64aafa",
        primaryHover: "#8cc8ff",
        primaryDisabled: "#465a78",
        danger: "#c86e6e",
        dangerHover: "#e68c8c",
        accent: "#ffd250",
        progressBg: "#1e2230",
        progressFill: "#78c88c",
        jointFill: "#dc7878",
        jointEdge: "#ffb4b4",
        limb: "#dcc86e",
        ground: "#5a8c5a",
      },
      fontFamily: {
        mono: [
          "Consolas",
          "Menlo",
          "Monaco",
          "ui-monospace",
          "SFMono-Regular",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
} satisfies Config;
