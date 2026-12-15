import type { Config } from "tailwindcss";

/**
 * ResearchFlow design tokens — "Midnight Atlas".
 *
 * One token set serves the Workstation and the Research Journey. The palette
 * pairs a deep, layered midnight environment with warm ivory type and a small
 * amount of luminous turquoise. Colour is an event, not a background fill.
 *
 * Every component must consume these semantic roles instead of a raw palette
 * value so the Workstation and the Journey stay one visual system.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        /* Interface sans. CJK and Arabic/Persian fallbacks are explicit: the
           generic `ui-sans-serif` stack is unreliable on Windows and would
           drop those scripts into a default serif. */
        sans: [
          "Inter",
          "Segoe UI",
          "PingFang SC",
          "Hiragino Sans GB",
          "Microsoft YaHei",
          "Vazirmatn",
          "Tahoma",
          "Noto Sans Arabic",
          "Noto Sans",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "sans-serif"
        ],
        display: [
          "Inter",
          "Segoe UI",
          "Vazirmatn",
          "Tahoma",
          "ui-sans-serif",
          "system-ui",
          "sans-serif"
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "Liberation Mono",
          "monospace"
        ],
        /* Kept for the single editorial/numerals role the old system used. */
        serif: ['Georgia', '"Iowan Old Style"', '"Times New Roman"', "serif"]
      },
      colors: {
        /* Structural separators only (dividers, card outlines). */
        border: "#24324a",
        /* Form-control borders: >=3:1 against all three surface tones. */
        control: "#617795",
        /* The page ground. Darkness is the first spatial layer. */
        canvas: "#070c15",
        /* Inset areas inside a raised card: chips, table heads, code blocks. */
        surface: "#0c1524",
        /* Raised work surfaces: cards, panels, dialogs. */
        raised: "#101b2e",
        /* A slightly warmer lift for hovered/selected rows. */
        "raised-hover": "#16243b",
        /* Loading placeholders. */
        shimmer: "#1a2942",
        ink: "#eef4fb",
        muted: "#9aabc4",
        /* Persian turquoise: focus, active state, illumination. */
        accent: "#5eead4",
        "accent-strong": "#2dd4bf",
        "accent-soft": "#134e4a",
        /* Iranian blue / lapis: spatial identity, selected highlights. */
        lapis: "#60a5fa",
        "lapis-soft": "#1e3a8a",
        /* Warm ivory, reserved for primary type and contrast surfaces. */
        ivory: "#f6f0e2",
        /* Semantic colours, AA-checked on the raised surface. */
        danger: "#fda4af",
        "danger-deep": "#fecdd3",
        "danger-surface": "#3a1220",
        "danger-border": "#7f1d3a",
        success: "#86efac",
        "success-surface": "#0b2b1d",
        "success-border": "#166534",
        warning: "#fcd34d",
        "warning-surface": "#33240a",
        "warning-border": "#78350f"
      },
      borderRadius: {
        sm: "0.25rem", // 4px
        DEFAULT: "0.5rem", // 8px — work surfaces
        md: "0.375rem", // 6px — controls
        lg: "0.75rem", // 12px — panels and dialogs
        xl: "1rem", // 16px — Journey overlays
        "2xl": "1.25rem"
      },
      boxShadow: {
        card: "0 1px 0 0 rgba(148,180,220,0.04) inset, 0 10px 30px -18px rgba(0,0,0,0.9)",
        raised:
          "0 1px 0 0 rgba(148,180,220,0.06) inset, 0 18px 50px -24px rgba(0,0,0,0.95)",
        overlay:
          "0 2px 0 0 rgba(148,180,220,0.06) inset, 0 30px 80px -32px rgba(0,0,0,0.98)",
        focus: "0 0 0 1px rgba(94,234,212,0.55), 0 0 24px -4px rgba(94,234,212,0.45)"
      },
      backgroundImage: {
        "atlas-grid":
          "linear-gradient(rgba(148,180,220,0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(148,180,220,0.055) 1px, transparent 1px)",
        "atlas-halo":
          "radial-gradient(1200px 600px at 18% -10%, rgba(45,212,191,0.10), transparent 60%), radial-gradient(900px 520px at 92% 0%, rgba(96,165,250,0.10), transparent 62%)"
      },
      backgroundSize: {
        grid: "56px 56px"
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(2px)" },
          to: { opacity: "1", transform: "none" }
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "none" }
        },
        shimmer: {
          from: { backgroundPosition: "200% 0" },
          to: { backgroundPosition: "-200% 0" }
        },
        "toast-in": {
          from: { opacity: "0", transform: "translateY(-4px) scale(0.98)" },
          to: { opacity: "1", transform: "none" }
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "0.55" },
          "50%": { opacity: "0.95" }
        },
        "atlas-drift": {
          from: { transform: "translate3d(0,0,0)" },
          to: { transform: "translate3d(-28px,-18px,0)" }
        }
      },
      animation: {
        "fade-in": "fade-in 200ms ease-out",
        "fade-up": "fade-up 320ms cubic-bezier(0.22,1,0.36,1) both",
        shimmer: "shimmer 1.8s linear infinite",
        "toast-in": "toast-in 200ms ease-out",
        "pulse-soft": "pulse-soft 3.8s ease-in-out infinite"
      }
    }
  },
  plugins: []
};

export default config;
