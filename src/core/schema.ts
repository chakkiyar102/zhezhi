import { z } from "zod";

export const FaceNameSchema = z.enum([
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
  "side",
  "slope",
]);
export type FaceName = z.infer<typeof FaceNameSchema>;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clampSize = (v: number) => Math.max(0.01, Math.min(1, v));

export const DecalSchema = z.object({
  face: FaceNameSchema,
  type: z.enum(["circle", "rect", "oval", "line"]),
  /** Normalized 0..1 coordinates on the face */
  x: z.coerce.number().transform(clamp01),
  y: z.coerce.number().transform(clamp01),
  w: z.coerce.number().transform(clampSize),
  h: z.coerce.number().transform(clampSize),
  color: z.string(),
});
export type DecalSpec = z.infer<typeof DecalSchema>;

export const AttachmentSchema = z.object({
  partId: z.string(),
  face: FaceNameSchema,
  note: z.string().optional(),
});
export type AttachmentSpec = z.infer<typeof AttachmentSchema>;

export const PartSpecSchema = z.object({
  id: z.string().min(1).max(12),
  name: z.string().min(1),
  shape: z.enum(["box", "cone", "frustum", "wedge"]),
  /** Dimensions in millimeters (mm) */
  width: z.coerce.number().positive(),
  height: z.coerce.number().positive(),
  depth: z.coerce.number().positive(),
  /** For frustum/cone: top radius ratio (0 for cone, >0 for frustum) */
  topScale: z.coerce.number().min(0).max(1.5).optional(),
  /** Number of radial segments for cone/frustum (default 6 or 8) */
  segments: z.coerce.number().int().min(3).max(16).optional(),
  /** Center position in millimeters (Y is up, ground is Y=0) */
  position: z.tuple([z.coerce.number(), z.coerce.number(), z.coerce.number()]),
  /** Euler rotation in degrees [rx, ry, rz] */
  rotation: z
    .tuple([z.coerce.number(), z.coerce.number(), z.coerce.number()])
    .default([0, 0, 0]),
  /** Primary hex color */
  color: z.string(),
  /** Optional per-face hex color overrides */
  faceColors: z.record(FaceNameSchema, z.string()).optional(),
  /** Optional decals drawn on specific faces */
  decals: z.array(DecalSchema).optional(),
  /** Which parent part this glues onto */
  attachTo: AttachmentSchema.optional(),
});
export type PartSpec = z.infer<typeof PartSpecSchema>;

export const PapercraftModelSchema = z.object({
  title: z.string().min(1),
  description: z.string().default("Custom printable papercraft model."),
  palette: z.array(z.string()).default(["#c97830", "#f2eee6", "#24211c"]),
  parts: z.array(PartSpecSchema).min(1).max(32),
});
export type PapercraftModel = z.infer<typeof PapercraftModelSchema>;

export type PaperSizeKey = "a4" | "letter";

export const PAPER_SIZES: Record<
  PaperSizeKey,
  { label: string; widthMm: number; heightMm: number; marginMm: number }
> = {
  a4: { label: "A4 (210 × 297 mm)", widthMm: 210, heightMm: 297, marginMm: 12 },
  letter: {
    label: "US Letter (8.5 × 11 in)",
    widthMm: 215.9,
    heightMm: 279.4,
    marginMm: 12,
  },
};
