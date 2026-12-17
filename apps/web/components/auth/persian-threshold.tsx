"use client";

import { useId, type CSSProperties } from "react";

type AuthVariant = "signin" | "signup";

type Vein = {
  readonly d: string;
  readonly width: number;
  readonly opacity: number;
  readonly delay: number;
  readonly variant?: AuthVariant;
};

const ARCH_OUTER =
  "M 140 710 V 390 C 140 285 225 185 330 125 C 345 117 355 105 360 72 C 365 105 375 117 390 125 C 495 185 580 285 580 390 V 710";
const ARCH_INNER =
  "M 176 700 V 400 C 176 305 248 218 340 164 C 351 158 357 147 360 120 C 363 147 369 158 380 164 C 472 218 544 305 544 400 V 700";
const ARCH_MUQARNAS_INNER =
  "M 214 378 C 214 310 270 244 360 192 C 450 244 506 310 506 378";
const ARCH_MUQARNAS_INNER_LOW =
  "M 252 352 C 252 304 296 254 360 218 C 424 254 468 304 468 352";

const VEINS: readonly Vein[] = [
  { d: "M -30 610 C 70 585 120 525 154 468 C 188 410 196 340 242 282", width: 2.1, opacity: 0.72, delay: 120 },
  { d: "M 750 610 C 650 585 600 525 566 468 C 532 410 524 340 478 282", width: 2.1, opacity: 0.72, delay: 180 },
  { d: "M -20 250 C 60 270 120 310 168 356", width: 1.6, opacity: 0.58, delay: 220 },
  { d: "M 740 250 C 660 270 600 310 552 356", width: 1.6, opacity: 0.58, delay: 260 },
  { d: "M 220 790 C 250 715 305 682 330 628 C 348 590 340 548 360 514", width: 1.9, opacity: 0.66, delay: 300 },
  { d: "M 500 790 C 470 715 415 682 390 628 C 372 590 380 548 360 514", width: 1.9, opacity: 0.66, delay: 340 },
  { d: "M 78 740 C 50 620 96 520 68 390 C 52 312 86 240 70 150", width: 1.3, opacity: 0.5, delay: 380 },
  { d: "M 642 740 C 670 620 624 520 652 390 C 668 312 634 240 650 150", width: 1.3, opacity: 0.5, delay: 420 },
  { d: "M 154 468 C 196 480 228 462 256 430", width: 0.9, opacity: 0.46, delay: 460 },
  { d: "M 566 468 C 524 480 492 462 464 430", width: 0.9, opacity: 0.46, delay: 500 },
  { d: "M 330 628 C 288 610 252 614 222 640", width: 0.8, opacity: 0.42, delay: 540 },
  { d: "M 390 628 C 432 610 468 614 498 640", width: 0.8, opacity: 0.42, delay: 580 },
  { d: "M 250 110 C 300 70 420 70 470 110", width: 1.1, opacity: 0.48, delay: 600 },
  { d: "M 120 330 C 150 360 170 402 190 442", width: 0.8, opacity: 0.38, delay: 640, variant: "signin" },
  { d: "M 600 330 C 570 360 550 402 530 442", width: 0.8, opacity: 0.38, delay: 680, variant: "signin" },
  { d: "M 360 760 C 340 700 390 652 360 590 C 335 532 385 474 360 414", width: 1.8, opacity: 0.62, delay: 240, variant: "signup" },
  { d: "M 150 760 C 200 700 210 630 250 590 C 280 560 290 520 320 490", width: 1.2, opacity: 0.5, delay: 320, variant: "signup" },
  { d: "M 570 760 C 520 700 510 630 470 590 C 440 560 430 520 400 490", width: 1.2, opacity: 0.5, delay: 360, variant: "signup" },
  { d: "M -20 420 C 100 420 170 350 260 300", width: 1.4, opacity: 0.46, delay: 400, variant: "signup" },
  { d: "M 740 420 C 620 420 550 350 460 300", width: 1.4, opacity: 0.46, delay: 440, variant: "signup" },
  { d: "M 300 86 C 328 56 392 56 420 86", width: 0.9, opacity: 0.44, delay: 500, variant: "signup" }
];

const MUQARNAS_CELLS = [
  { x: 360, y: 142, w: 30, h: 32 },
  { x: 327, y: 156, w: 24, h: 28 },
  { x: 393, y: 156, w: 24, h: 28 },
  { x: 296, y: 174, w: 22, h: 26 },
  { x: 424, y: 174, w: 22, h: 26 },
  { x: 268, y: 194, w: 20, h: 24 },
  { x: 452, y: 194, w: 20, h: 24 }
] as const;

const STARS = [
  [96, 118, 1.5], [126, 86, 1], [602, 102, 1.4], [632, 152, 1], [70, 620, 1.2],
  [654, 600, 1.5], [118, 690, 1], [608, 676, 1.1], [208, 62, 0.9], [512, 62, 1],
  [36, 430, 0.9], [684, 454, 1.1], [318, 24, 0.8], [410, 28, 0.9]
] as const;

function polar(cx: number, cy: number, radius: number, angle: number): [number, number] {
  return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
}

function starPoints(
  cx: number,
  cy: number,
  points: number,
  outer: number,
  inner: number,
  rotation = -Math.PI / 2
): string {
  const coordinates: string[] = [];
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index * Math.PI) / points;
    const [x, y] = polar(cx, cy, radius, angle);
    coordinates.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return coordinates.join(" ");
}

function petalPath(
  cx: number,
  cy: number,
  angle: number,
  innerRadius: number,
  outerRadius: number,
  halfWidth: number
): string {
  const midRadius = (innerRadius + outerRadius) / 2;
  const [ix, iy] = polar(cx, cy, innerRadius, angle);
  const [ox, oy] = polar(cx, cy, outerRadius, angle);
  const [mx, my] = polar(cx, cy, midRadius, angle);
  const [m1x, m1y] = [mx - Math.sin(angle) * halfWidth, my + Math.cos(angle) * halfWidth];
  const [m2x, m2y] = [mx + Math.sin(angle) * halfWidth, my - Math.cos(angle) * halfWidth];
  return `M ${ix.toFixed(2)} ${iy.toFixed(2)} Q ${m1x.toFixed(2)} ${m1y.toFixed(2)} ${ox.toFixed(2)} ${oy.toFixed(2)} Q ${m2x.toFixed(2)} ${m2y.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} Z`;
}

function muqarnasPath(x: number, y: number, w: number, h: number): string {
  const half = w / 2;
  return [
    `M ${x - half} ${y + h}`,
    `L ${x - half} ${y + h * 0.34}`,
    `Q ${x - half} ${y} ${x} ${y - w * 0.12}`,
    `Q ${x + half} ${y} ${x + half} ${y + h * 0.34}`,
    `L ${x + half} ${y + h}`,
    "Z"
  ].join(" ");
}

function delayStyle(delay: number): CSSProperties {
  return { "--rf-auth-delay": `${delay}ms` } as CSSProperties;
}

/**
 * Procedural Persianate architectural threshold: girih tilework, a four-centred
 * pointed arch with muqarnas vaulting, radial geometry, flowing turquoise veins
 * and restrained gold illumination. Sign in renders an already-open, warm
 * threshold; sign up unfolds a larger radial composition and ascending path.
 */
export function PersianThreshold({ variant }: { variant: AuthVariant }) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (name: string) => `rf-auth-${rawId}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;
  const veins = VEINS.filter((vein) => !vein.variant || vein.variant === variant);
  const petals = Array.from({ length: 16 }, (_, index) => {
    const angle = (index / 16) * Math.PI * 2 - Math.PI / 2;
    const long = index % 2 === 0;
    return {
      key: `petal-${index}`,
      d: petalPath(360, 292, angle, long ? 178 : 190, long ? 344 : 296, long ? 17 : 11),
      delay: 280 + index * 46,
      long
    };
  });

  return (
    <svg
      aria-hidden="true"
      className="rf-auth-threshold-svg"
      data-auth-threshold={variant}
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
      viewBox="0 0 720 760"
    >
      <defs>
        <radialGradient id={id("aura")} cx="50%" cy="48%" r="56%">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-turq-deep))" stopOpacity="0.2" />
          <stop offset="52%" stopColor="rgb(var(--rf-auth-c-teal))" stopOpacity="0.09" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-page))" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("warm-glow")} cx="50%" cy="46%" r="58%">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-glow-warm))" stopOpacity="0.56" />
          <stop offset="34%" stopColor="rgb(var(--rf-auth-c-turq))" stopOpacity="0.2" />
          <stop offset="72%" stopColor="rgb(var(--rf-auth-c-teal))" stopOpacity="0.08" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-page-deep))" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("cool-glow")} cx="50%" cy="46%" r="58%">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-turq-soft))" stopOpacity="0.46" />
          <stop offset="36%" stopColor="rgb(var(--rf-auth-c-turq-deep))" stopOpacity="0.22" />
          <stop offset="74%" stopColor="rgb(var(--rf-auth-c-lapis))" stopOpacity="0.08" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-page-deep))" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("arch-stone")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-arch-top))" />
          <stop offset="46%" stopColor="rgb(var(--rf-auth-c-arch-mid))" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-arch-bottom))" />
        </linearGradient>
        <linearGradient id={id("vein")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-turq))" stopOpacity="0.15" />
          <stop offset="38%" stopColor="rgb(var(--rf-auth-c-turq-soft))" stopOpacity="0.92" />
          <stop offset="72%" stopColor="rgb(var(--rf-auth-c-turq-deep))" stopOpacity="0.72" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-gold-bright))" stopOpacity="0.36" />
        </linearGradient>
        <linearGradient id={id("gold")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-gold-light))" />
          <stop offset="48%" stopColor="rgb(var(--rf-auth-c-gold))" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-gold-dark))" />
        </linearGradient>
        <linearGradient id={id("tile-glaze")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-tile-a))" />
          <stop offset="42%" stopColor="rgb(var(--rf-auth-c-teal))" />
          <stop offset="76%" stopColor="rgb(var(--rf-auth-c-teal-dark))" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-lapis-deep))" />
        </linearGradient>
        <linearGradient id={id("arch-band")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(var(--rf-auth-c-turq-deep))" stopOpacity="0.95" />
          <stop offset="46%" stopColor="rgb(var(--rf-auth-c-teal))" stopOpacity="0.92" />
          <stop offset="100%" stopColor="rgb(var(--rf-auth-c-lapis-deep))" stopOpacity="0.95" />
        </linearGradient>
        <pattern id={id("girih")} width="120" height="120" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="rgb(var(--rf-auth-c-turq) / 0.25)" strokeWidth="1">
            <rect x="25" y="25" width="70" height="70" />
            <rect x="25" y="25" width="70" height="70" transform="rotate(45 60 60)" />
          </g>
          <g fill="none" stroke="rgb(var(--rf-auth-c-lapis) / 0.18)" strokeWidth="0.8">
            <path d="M60 0 V120 M0 60 H120" />
            <path d="M25 25 L95 95 M95 25 L25 95" stroke="rgb(var(--rf-auth-c-gold) / 0.2)" />
          </g>
          <polygon
            points="60,42 78,60 60,78 42,60"
            fill="rgb(var(--rf-auth-c-turq-deep) / 0.1)"
            stroke="rgb(var(--rf-auth-c-gold) / 0.38)"
            strokeWidth="1"
          />
          <circle cx="60" cy="60" r="3.6" fill="rgb(var(--rf-auth-c-turq) / 0.26)" />
        </pattern>
        <pattern id={id("tile-band")} width="32" height="32" patternUnits="userSpaceOnUse">
          <rect width="32" height="32" fill="rgb(var(--rf-auth-c-tile-ground))" />
          <path
            d="M16 2 L30 16 L16 30 L2 16 Z"
            fill="rgb(var(--rf-auth-c-turq-deep) / 0.22)"
            stroke="rgb(var(--rf-auth-c-turq) / 0.58)"
            strokeWidth="1"
          />
          <path
            d="M16 8 L24 16 L16 24 L8 16 Z"
            fill="none"
            stroke="rgb(var(--rf-auth-c-gold) / 0.5)"
            strokeWidth="0.8"
          />
          <circle cx="16" cy="16" r="1.5" fill="rgb(var(--rf-auth-c-ivory) / 0.68)" />
        </pattern>
        <mask id={id("tile-mask")} maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="760">
          <radialGradient id={id("tile-mask-gradient")} cx="50%" cy="46%" r="64%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="58%" stopColor="#ffffff" stopOpacity="0.68" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.06" />
          </radialGradient>
          <rect width="720" height="760" fill={url("tile-mask-gradient")} />
        </mask>
      </defs>

      {/* Atmospheric threshold aura and tiled ground. */}
      <ellipse className="rf-auth-threshold-aura" cx="360" cy="360" fill={url("aura")} rx="340" ry="380" />
      <rect
        className="rf-auth-tile-field"
        fill={url("girih")}
        height="760"
        mask={url("tile-mask")}
        width="720"
      />

      {/* Sign-up: radial geometry unfolding around the threshold. */}
      {variant === "signup" ? (
        <g className="rf-auth-unfolding-star">
          {petals.map((petal) => (
            <path
              className="rf-auth-petal"
              d={petal.d}
              fill={petal.long ? "rgb(var(--rf-auth-c-turq-deep) / 0.055)" : "rgb(var(--rf-auth-c-lapis) / 0.045)"}
              key={petal.key}
              stroke={petal.long ? "rgb(var(--rf-auth-c-turq) / 0.6)" : "rgb(var(--rf-auth-c-gold) / 0.45)"}
              strokeWidth={petal.long ? 1.25 : 0.9}
              style={delayStyle(petal.delay)}
            />
          ))}
          <circle
            className="rf-auth-rosette-ring"
            cx="360"
            cy="292"
            fill="none"
            opacity="0.6"
            r="160"
            stroke="rgb(var(--rf-auth-c-gold) / 0.5)"
            strokeDasharray="5 9"
            strokeWidth="1.2"
          />
          <circle
            cx="360"
            cy="292"
            fill="none"
            opacity="0.3"
            r="182"
            stroke="rgb(var(--rf-auth-c-turq) / 0.5)"
            strokeWidth="0.8"
          />
        </g>
      ) : null}

      {/* Corner arabesque tracery; symmetrical in both directions. */}
      <g className="rf-auth-arabesque" fill="none" stroke={url("gold")} strokeLinecap="round">
        <g opacity="0.52">
          <path d="M 20 62 C 64 62 98 84 116 126 C 92 118 72 102 58 80 C 48 68 34 64 20 66" strokeWidth="1.2" />
          <path d="M 42 98 C 60 104 76 116 88 136" strokeWidth="0.9" />
          <path d="M 56 80 C 66 72 78 68 92 68" strokeWidth="0.8" />
          <path d="M 92 68 L 98 62 L 104 68 L 98 74 Z" fill={url("gold")} stroke="none" />
          <circle cx="116" cy="126" r="2.4" fill="rgb(var(--rf-auth-c-turq))" stroke="none" />
        </g>
        <g transform="translate(720 0) scale(-1 1)" opacity="0.52">
          <path d="M 20 62 C 64 62 98 84 116 126 C 92 118 72 102 58 80 C 48 68 34 64 20 66" strokeWidth="1.2" />
          <path d="M 42 98 C 60 104 76 116 88 136" strokeWidth="0.9" />
          <path d="M 56 80 C 66 72 78 68 92 68" strokeWidth="0.8" />
          <path d="M 92 68 L 98 62 L 104 68 L 98 74 Z" fill={url("gold")} stroke="none" />
          <circle cx="116" cy="126" r="2.4" fill="rgb(var(--rf-auth-c-turq))" stroke="none" />
        </g>
        <g transform="translate(0 760) scale(1 -1)" opacity="0.38">
          <path d="M 24 74 C 62 74 92 96 108 132 C 86 122 68 106 54 88 C 44 78 34 76 24 78" strokeWidth="1.1" />
          <path d="M 54 88 C 64 80 76 76 88 76" strokeWidth="0.8" />
        </g>
        <g transform="translate(720 760) scale(-1 -1)" opacity="0.38">
          <path d="M 24 74 C 62 74 92 96 108 132 C 86 122 68 106 54 88 C 44 78 34 76 24 78" strokeWidth="1.1" />
          <path d="M 54 88 C 64 80 76 76 88 76" strokeWidth="0.8" />
        </g>
      </g>

      {/* Side tile panels, lintel and plinth: architectural framing. */}
      <g className="rf-auth-tile-frame">
        <rect x="40" y="248" width="68" height="430" fill={url("girih")} opacity="0.72" stroke="rgb(var(--rf-auth-c-gold) / 0.46)" strokeWidth="1.2" />
        <rect x="612" y="248" width="68" height="430" fill={url("girih")} opacity="0.72" stroke="rgb(var(--rf-auth-c-gold) / 0.46)" strokeWidth="1.2" />
        <rect x="49" y="258" width="50" height="410" fill="none" opacity="0.5" stroke="rgb(var(--rf-auth-c-turq) / 0.4)" strokeWidth="0.8" />
        <rect x="621" y="258" width="50" height="410" fill="none" opacity="0.5" stroke="rgb(var(--rf-auth-c-turq) / 0.4)" strokeWidth="0.8" />
        {[282, 672].map((y) => (
          <g key={`panel-ornament-${y}`} fill={url("gold")}>
            <path d={`M 74 ${y - 8} L 82 ${y} L 74 ${y + 8} L 66 ${y} Z`} />
            <path d={`M 646 ${y - 8} L 654 ${y} L 646 ${y + 8} L 638 ${y} Z`} />
          </g>
        ))}
        <rect x="86" y="28" width="548" height="16" fill={url("tile-band")} stroke="rgb(var(--rf-auth-c-gold) / 0.58)" strokeWidth="1.2" />
        <path d="M 86 28 H 634 M 86 44 H 634" stroke="rgb(var(--rf-auth-c-turq) / 0.36)" strokeWidth="0.8" />
        <rect x="102" y="700" width="516" height="24" fill={url("tile-band")} stroke="rgb(var(--rf-auth-c-gold) / 0.58)" strokeWidth="1.2" />
        <rect x="78" y="724" width="564" height="14" fill={url("girih")} opacity="0.85" stroke="rgb(var(--rf-auth-c-gold) / 0.4)" strokeWidth="1" />
      </g>

      {/* Threshold glow and arch interior. */}
      <g className="rf-auth-arch-group">
        <path d={ARCH_OUTER} fill={url("arch-stone")} />
        <path
          className="rf-auth-threshold-glow"
          d={ARCH_INNER}
          fill={variant === "signin" ? url("warm-glow") : url("cool-glow")}
        />
        <path
          className="rf-auth-threshold-core"
          d={ARCH_INNER}
          fill={variant === "signin" ? "rgb(var(--rf-auth-c-glow-warm) / 0.08)" : "rgb(var(--rf-auth-c-turq) / 0.08)"}
        />

        {/* Layered muqarnas-inspired vault lines and cells. */}
        <g className="rf-auth-muqarnas">
          <path d={ARCH_MUQARNAS_INNER} fill="none" opacity="0.46" stroke={url("gold")} strokeWidth="1.1" />
          <path d={ARCH_MUQARNAS_INNER_LOW} fill="none" opacity="0.38" stroke="rgb(var(--rf-auth-c-turq) / 0.75)" strokeWidth="0.9" />
          {MUQARNAS_CELLS.map((cell, index) => (
            <path
              d={muqarnasPath(cell.x, cell.y, cell.w, cell.h)}
              fill={index % 2 === 0 ? "rgb(var(--rf-auth-c-muq-a) / 0.34)" : "rgb(var(--rf-auth-c-lapis) / 0.28)"}
              key={`muqarnas-${index}`}
              stroke="rgb(var(--rf-auth-c-gold) / 0.58)"
              strokeWidth="0.9"
            />
          ))}
        </g>

        {/* Rosette / geometric star inside the arch. */}
        <g className="rf-auth-rosette">
          <circle cx="360" cy="290" fill="none" opacity="0.42" r="86" stroke="rgb(var(--rf-auth-c-gold) / 0.55)" strokeDasharray="2 6" strokeWidth="1.1" />
          <circle cx="360" cy="290" fill="none" opacity="0.34" r="62" stroke="rgb(var(--rf-auth-c-turq) / 0.6)" strokeWidth="0.9" />
          <polygon
            fill="rgb(var(--rf-auth-c-turq-deep) / 0.1)"
            points={starPoints(360, 290, 16, 74, 35)}
            stroke={url("gold")}
            strokeWidth="1.35"
          />
          <polygon
            fill="rgb(var(--rf-auth-c-turq) / 0.14)"
            points={starPoints(360, 290, 8, 46, 22, -Math.PI / 2 + Math.PI / 8)}
            stroke="rgb(var(--rf-auth-c-ivory) / 0.56)"
            strokeWidth="1"
          />
          {Array.from({ length: 16 }, (_, index) => {
            const angle = (index / 16) * Math.PI * 2;
            const [x1, y1] = polar(360, 290, 88, angle);
            const [x2, y2] = polar(360, 290, 102, angle);
            return (
              <line
                key={`rosette-ray-${index}`}
                opacity="0.38"
                stroke="rgb(var(--rf-auth-c-gold) / 0.7)"
                strokeWidth="0.8"
                x1={x1}
                x2={x2}
                y1={y1}
                y2={y2}
              />
            );
          })}
          <path
            d="M 360 272 L 372 290 L 360 308 L 348 290 Z"
            fill={variant === "signin" ? "rgb(var(--rf-auth-c-glow-warm) / 0.68)" : "rgb(var(--rf-auth-c-turq-soft) / 0.68)"}
            stroke="rgb(var(--rf-auth-c-ivory) / 0.65)"
            strokeWidth="0.8"
          />
          <circle cx="360" cy="290" fill="rgb(var(--rf-auth-c-page-deep) / 0.8)" r="6" stroke="rgb(var(--rf-auth-c-gold) / 0.75)" strokeWidth="1" />
        </g>

        {/* Sign in: an already-open, warm threshold with two door leaves. */}
        {variant === "signin" ? (
          <g className="rf-auth-open-doors">
            <path
              d="M 182 698 V 414 C 198 424 216 438 232 456 V 698 Z"
              fill="rgb(var(--rf-auth-c-glow-warm) / 0.045)"
              stroke="rgb(var(--rf-auth-c-gold) / 0.5)"
              strokeWidth="1.1"
            />
            <path
              d="M 538 698 V 414 C 522 424 504 438 488 456 V 698 Z"
              fill="rgb(var(--rf-auth-c-glow-warm) / 0.045)"
              stroke="rgb(var(--rf-auth-c-gold) / 0.5)"
              strokeWidth="1.1"
            />
            <path d="M 204 468 V 676 M 516 468 V 676" opacity="0.45" stroke="rgb(var(--rf-auth-c-turq) / 0.7)" strokeWidth="0.8" />
            <path d="M 360 712 V 560" opacity="0.32" stroke="rgb(var(--rf-auth-c-glow-warm) / 0.75)" strokeDasharray="3 8" strokeWidth="1" />
            <path d="M 336 706 H 384" opacity="0.55" stroke="rgb(var(--rf-auth-c-gold) / 0.8)" strokeWidth="1.2" />
          </g>
        ) : (
          /* Sign up: ascending path of illuminated diamonds through the arch. */
          <g className="rf-auth-ascending-path">
            {[664, 614, 566, 520, 476, 434, 394].map((y, index) => {
              const size = 11 - index * 0.9;
              return (
                <path
                  className="rf-auth-path-diamond"
                  d={`M 360 ${y - size} L ${360 + size * 0.72} ${y} L 360 ${y + size} L ${360 - size * 0.72} ${y} Z`}
                  fill={index % 2 === 0 ? "rgb(var(--rf-auth-c-turq) / 0.3)" : "rgb(var(--rf-auth-c-gold) / 0.24)"}
                  key={`path-diamond-${y}`}
                  stroke={index % 2 === 0 ? "rgb(var(--rf-auth-c-turq-soft) / 0.72)" : "rgb(var(--rf-auth-c-gold) / 0.72)"}
                  strokeWidth="0.9"
                  style={delayStyle(620 + index * 80)}
                />
              );
            })}
            <path d="M 360 684 V 416" opacity="0.24" stroke="rgb(var(--rf-auth-c-turq) / 0.7)" strokeDasharray="2 7" strokeWidth="0.9" />
          </g>
        )}

        {/* Arch border: gold rim, dark glazing, tilework band, inner line. */}
        <path d={ARCH_OUTER} fill="none" opacity="0.75" stroke={url("gold")} strokeWidth="30" />
        <path d={ARCH_OUTER} fill="none" stroke="rgb(var(--rf-auth-c-arch-core))" strokeWidth="25" />
        <path d={ARCH_OUTER} fill="none" stroke={url("tile-band")} strokeWidth="21" />
        <path d={ARCH_OUTER} fill="none" opacity="0.72" stroke="rgb(var(--rf-auth-c-turq) / 0.55)" strokeWidth="1.1" />
        <path d={ARCH_INNER} fill="none" opacity="0.88" stroke={url("gold")} strokeWidth="2" />
        <path d={ARCH_INNER} fill="none" opacity="0.55" stroke="rgb(var(--rf-auth-c-turq) / 0.7)" strokeWidth="0.8" />
        <path
          d={ARCH_OUTER}
          fill="none"
          opacity="0.8"
          stroke="rgb(var(--rf-auth-c-ivory) / 0.38)"
          strokeDasharray="2 16"
          strokeLinecap="round"
          strokeWidth="3"
        />
      </g>

      {/* Flowing turquoise veins and fine branches. */}
      <g className="rf-auth-veins">
        {veins.map((vein, index) => (
          <g key={`vein-${index}`}>
            <path
              d={vein.d}
              fill="none"
              opacity={vein.opacity * 0.2}
              stroke="rgb(var(--rf-auth-c-turq))"
              strokeLinecap="round"
              strokeWidth={vein.width * 2.8}
            />
            <path
              className="rf-auth-vein"
              d={vein.d}
              fill="none"
              opacity={vein.opacity}
              pathLength={1}
              stroke={url("vein")}
              strokeLinecap="round"
              strokeWidth={vein.width}
              style={delayStyle(vein.delay)}
            />
          </g>
        ))}
        <path
          className="rf-auth-vein"
          d="M 360 700 C 356 650 364 610 360 572"
          fill="none"
          opacity="0.5"
          pathLength={1}
          stroke={url("vein")}
          strokeLinecap="round"
          strokeWidth="1.1"
          style={delayStyle(680)}
        />
      </g>

      {/* Restrained glazed gold stars / mineral specks. */}
      <g className="rf-auth-specks">
        {STARS.map(([x, y, size], index) => (
          <g key={`speck-${index}`} transform={`translate(${x} ${y})`}>
            <path
              d={`M 0 ${-size * 2.2} L ${size * 0.7} ${-size * 0.7} L ${size * 2.2} 0 L ${size * 0.7} ${size * 0.7} L 0 ${size * 2.2} L ${-size * 0.7} ${size * 0.7} L ${-size * 2.2} 0 L ${-size * 0.7} ${-size * 0.7} Z`}
              fill={index % 3 === 0 ? "rgb(var(--rf-auth-c-turq))" : "rgb(var(--rf-auth-c-gold-bright))"}
              opacity={index % 3 === 0 ? 0.48 : 0.42}
            />
          </g>
        ))}
      </g>
    </svg>
  );
}
