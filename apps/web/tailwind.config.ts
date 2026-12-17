import type { Config } from "tailwindcss";

/**
 * ResearchFlow design tokens — one semantic system, two visual environments.
 *
 * Every semantic colour resolves through CSS custom properties (RGB channels)
 * defined in `app/globals.css` for Night Mode (`:root` / `[data-theme="dark"]`)
 * and Day Mode (`[data-theme="light"]`). Components consume semantic roles,
 * never raw palette values, so the whole workstation, Galaxy, Journey and
 * authentication respond to an appearance change without per-component forks.
 */
const token = (name: string) => `rgb(var(--rf-${name}) / <alpha-value>)`;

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
        /* Classical document / scholarly editorial role. */
        serif: ['Georgia', '"Iowan Old Style"', '"Times New Roman"', "serif"]
      },
      colors: {
        /* Structural separators and control outlines. */
        border: token("border"),
        divider: token("divider"),
        "border-strong": token("border-strong"),
        control: token("control"),
        focus: token("focus"),
        selected: token("selected"),
        /* Grounds and surfaces. */
        canvas: token("canvas"),
        sunken: token("sunken"),
        surface: token("surface"),
        raised: token("raised"),
        "raised-hover": token("raised-hover"),
        overlay: token("overlay"),
        shimmer: token("shimmer"),
        inverse: token("inverse"),
        "inverse-ink": token("inverse-ink"),
        scrim: token("scrim"),
        /* Type roles. */
        ink: token("ink"),
        heading: token("heading"),
        muted: token("muted"),
        meta: token("meta"),
        disabled: token("disabled"),
        link: token("link"),
        ivory: token("ivory"),
        /* Illumination and brand materials. */
        accent: token("accent"),
        "accent-strong": token("accent-strong"),
        "accent-soft": token("accent-soft"),
        "accent-contrast": token("accent-contrast"),
        lapis: token("lapis"),
        "lapis-soft": token("lapis-soft"),
        jade: token("jade"),
        terracotta: token("terracotta"),
        gold: token("gold"),
        "gold-bright": token("gold-bright"),
        parchment: token("parchment"),
        "aged-leaf": token("aged-leaf"),
        "ink-brown": token("ink-brown"),
        cloth: token("cloth"),
        /* Status roles, each with its own surface/border/contrast pair. */
        danger: token("danger"),
        "danger-deep": token("danger-deep"),
        "danger-surface": token("danger-surface"),
        "danger-border": token("danger-border"),
        "danger-contrast": token("danger-contrast"),
        success: token("success"),
        "success-deep": token("success-deep"),
        "success-surface": token("success-surface"),
        "success-border": token("success-border"),
        "success-contrast": token("success-contrast"),
        warning: token("warning"),
        "warning-surface": token("warning-surface"),
        "warning-border": token("warning-border"),
        "warning-contrast": token("warning-contrast")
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
        card: "var(--rf-shadow-card)",
        raised: "var(--rf-shadow-raised)",
        overlay: "var(--rf-shadow-overlay)",
        focus: "var(--rf-shadow-focus)"
      },
      backgroundImage: {
        "atlas-grid":
          "linear-gradient(rgb(var(--rf-atlas-line) / 0.055) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--rf-atlas-line) / 0.055) 1px, transparent 1px)",
        "atlas-halo":
          "radial-gradient(1200px 600px at 18% -10%, rgb(var(--rf-accent-strong) / 0.10), transparent 60%), radial-gradient(900px 520px at 92% 0%, rgb(var(--rf-lapis) / 0.10), transparent 62%)"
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
