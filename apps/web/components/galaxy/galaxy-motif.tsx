"use client";

import { hashStringToUnit } from "@/lib/galaxy/model";
import { DOCUMENT_PALETTE } from "./galaxy-paper";

/**
 * Shared classical-folio SVG motif used by the Galaxy Portal and the 2D
 * accessible fallback. No circles or spheres represent papers: every node is a
 * bound folio with cover boards, a spine, layered leaves, a parchment title
 * leaf, an illumination rosette and a bookmark ribbon.
 */
export function DocumentGlyph({
  title,
  accent = DOCUMENT_PALETTE.ivory,
  open = false,
  focal = false,
  active = false,
  glyphState
}: {
  title: string;
  accent?: string;
  open?: boolean;
  focal?: boolean;
  active?: boolean;
  glyphState?: "focal" | "selected" | "hovered" | "default";
}) {
  const seed = hashStringToUnit(title);
  const lineOne = 17 + seed * 5;
  const lineTwo = 12 + seed * 6;
  const lineThree = 8 + seed * 5;
  const state = glyphState ?? (focal ? "focal" : active ? "selected" : "default");
  const showFrame = focal || active;
  const leafTransform = open ? "rotate(-7 10 8)" : undefined;
  return (
    <g
      data-galaxy-document-glyph="true"
      data-document-state={open ? "open" : "closed"}
      data-document-role={state}
    >
      {showFrame ? (
        <g fill="none" stroke={accent} strokeLinecap="round" strokeWidth="1.1">
          <rect
            height="60"
            opacity={focal ? "0.55" : "0.42"}
            rx="3"
            width="48"
            x="2"
            y="3"
          />
          <path d="M2 10 V3 H9" opacity="0.85" />
          <path d="M43 3 H50 V10" opacity="0.85" />
          <path d="M50 56 V63 H43" opacity="0.85" />
          <path d="M9 63 H2 V56" opacity="0.85" />
        </g>
      ) : null}
      <rect className="rf-galaxy-doc-shadow" height="56" rx="2" width="40" x="6" y="6" />
      {/* Cover board and spine (book cloth with antique-gold bands). */}
      <rect
        fill={DOCUMENT_PALETTE.cloth}
        height="56"
        rx="1.5"
        stroke={DOCUMENT_PALETTE.gold}
        strokeOpacity="0.5"
        strokeWidth="0.7"
        width="40"
        x="4"
        y="5"
      />
      <rect fill={DOCUMENT_PALETTE.clothDeep} height="56" width="6" x="4" y="5" />
      <path
        d="M4 14 H10 M4 52 H10"
        stroke={DOCUMENT_PALETTE.gold}
        strokeOpacity="0.75"
        strokeWidth="0.7"
      />
      {/* Layered leaf edges of the page block. */}
      <rect fill={DOCUMENT_PALETTE.agedLeaf} height="52" width="32" x="10" y="7.5" />
      <path
        d="M41 9 V59 M42.1 9.4 V59.4 M43.2 10 V59.8"
        stroke="#b7a480"
        strokeOpacity="0.75"
        strokeWidth="0.55"
      />
      <path
        d="M10.5 58.4 H42.5 M11 59.5 H43"
        stroke="#b7a480"
        strokeOpacity="0.65"
        strokeWidth="0.5"
      />
      {/* Hinged parchment title leaf. */}
      <g transform={leafTransform}>
        <rect
          fill={DOCUMENT_PALETTE.parchment}
          height="50"
          stroke={DOCUMENT_PALETTE.gold}
          strokeWidth="0.7"
          width="31.5"
          x="10"
          y="8"
        />
        <rect
          fill="none"
          height="45"
          opacity="0.6"
          stroke={DOCUMENT_PALETTE.gold}
          strokeWidth="0.5"
          width="27"
          x="12.3"
          y="10.5"
        />
        {/* Illumination rosette. */}
        <g transform="translate(25.8 15.4)" stroke={DOCUMENT_PALETTE.gold} strokeWidth="0.55">
          <path d="M0 -3.2 L0 3.2 M-3.2 0 L3.2 0 M-2.2 -2.2 L2.2 2.2 M2.2 -2.2 L-2.2 2.2" />
          <path
            d="M0 -2.1 L0.7 -0.7 L2.1 0 L0.7 0.7 L0 2.1 L-0.7 0.7 L-2.1 0 L-0.7 -0.7 Z"
            fill={DOCUMENT_PALETTE.gold}
            fillOpacity="0.75"
            stroke="none"
          />
        </g>
        {/* Ink title lines (the full title remains available in labels/ARIA). */}
        <path
          d={`M15.5 23 H${15.5 + lineOne} M15.5 27 H${15.5 + lineTwo} M15.5 31 H${15.5 + lineThree}`}
          stroke={DOCUMENT_PALETTE.inkBrown}
          strokeLinecap="round"
          strokeWidth="1.25"
        />
        <path
          d="M15.5 37.5 H26.5"
          stroke={DOCUMENT_PALETTE.inkBrown}
          strokeLinecap="round"
          strokeOpacity="0.5"
          strokeWidth="0.8"
        />
        <path
          d="M15.5 43 H29"
          stroke={DOCUMENT_PALETTE.gold}
          strokeLinecap="round"
          strokeOpacity="0.7"
          strokeWidth="0.6"
        />
        <rect
          fill={accent}
          height="6.5"
          opacity="0.92"
          rx="0.4"
          width="2.5"
          x="34"
          y="57.5"
        />
      </g>
    </g>
  );
}

/** Dark scholarly label plate rendered in SVG for fallback nodes. */
export function DocumentLabelPlate({
  x,
  y,
  width,
  height,
  lines,
  accent,
  glyph,
  glyphMirror = false
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  lines: readonly string[];
  accent: string;
  glyph?: string | undefined;
  glyphMirror?: boolean | undefined;
}) {
  return (
    <g data-galaxy-label-plate="true">
      <rect
        className="rf-galaxy-label-plate-bg rf-galaxy-label-plate-border"
        height={height}
        rx="4"
        strokeWidth="0.8"
        width={width}
        x={x}
        y={y}
      />
      <rect fill={accent} height={height - 8} opacity="0.9" rx="1" width="2.2" x={x + 5} y={y + 4} />
      {lines.map((line, index) => (
        <text
          className="rf-galaxy-label-plate-ink"
          fontFamily='Georgia, "Iowan Old Style", "Times New Roman", serif'
          fontSize={lines.length > 1 ? "12.5" : "13.5"}
          fontWeight="600"
          key={index}
          x={x + 12}
          y={y + (lines.length > 1 ? 16 + index * 15 : height / 2 + 4)}
        >
          {line}
        </text>
      ))}
      {glyph ? (
        <text
          className={glyphMirror ? "rf-directional" : undefined}
          fill={accent}
          fontFamily='Georgia, "Iowan Old Style", "Times New Roman", serif'
          fontSize="13"
          fontWeight="600"
          textAnchor="end"
          x={x + width - 7}
          y={y + height / 2 + 4}
        >
          {glyph}
        </text>
      ) : null}
    </g>
  );
}

/** Arrowhead marker for directed CITES relationships in SVG views. */
export function RelationshipArrowMarker({
  id,
  color
}: {
  id: string;
  color: string;
}) {
  return (
    <marker
      id={id}
      markerHeight="8"
      markerUnits="userSpaceOnUse"
      markerWidth="8"
      orient="auto"
      refX="7"
      refY="4"
      viewBox="0 0 8 8"
    >
      <path d="M0 0.6 L7.6 4 L0 7.4 Z" fill={color} />
    </marker>
  );
}
