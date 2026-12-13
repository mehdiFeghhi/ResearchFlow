import { z } from "zod";
import { annotationTypes } from "@paper-viewer/core/labels";

const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const scaledRect = z.object({
  x1: coordinate,
  y1: coordinate,
  x2: coordinate,
  y2: coordinate,
  width: z.number().finite().min(0).max(1_000_000),
  height: z.number().finite().min(0).max(1_000_000),
  pageNumber: z.number().int().positive().optional()
});

export const createAnnotationSchema = z
  .object({
    type: z.enum(annotationTypes),
    pageNumber: z.number().int().positive(),
    position: z.object({
      boundingRect: scaledRect,
      // Area selections legitimately carry no rects — react-pdf-highlighter
      // builds them from `boundingRect` alone and emits `rects: []`. Text
      // highlights must still ship at least one rect (checked below).
      // react-pdf-highlighter emits one rect per line; a 500-rect selection is
      // already far beyond any real highlight. The bound is what removes the
      // unbounded-array amplification described by GHSA-mrhx-c7xc-m3w5.
      rects: z.array(scaledRect).max(500),
      pageNumber: z.number().int().positive(),
      usePdfCoordinates: z.boolean().optional()
    }),
    quotedText: z.string().max(4000).optional(),
    // Screenshot of the selected region, produced client-side by
    // react-pdf-highlighter. Only area selections have one.
    areaImage: z
      .string()
      .regex(/^data:image\/(png|jpeg);base64,/)
      .max(500_000)
      .optional(),
    labelIds: z.array(z.string()).max(10).default([]),
    firstComment: z.string().min(1).max(5000).optional()
  })
  .refine((input) => input.position.pageNumber === input.pageNumber, {
    message: "pageNumber mismatch",
    path: ["position", "pageNumber"]
  })
  .refine((input) => input.type !== "highlight" || input.position.rects.length > 0, {
    message: "highlight requires at least one rect",
    path: ["position", "rects"]
  })
  .refine((input) => input.type === "area" || input.areaImage === undefined, {
    message: "areaImage is only allowed on area annotations",
    path: ["areaImage"]
  });

