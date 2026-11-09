import { z } from "zod";

const checkSchema = z.object({
  name: z.string(),
  status: z.enum(["running", "passed", "failed"]),
  detail: z.string(),
});
export const reportSchema = z.object({
  capturedAt: z.string(),
  userAgent: z.string(),
  origin: z.string(),
  execution: z.literal("dedicated-worker"),
  checks: z.array(checkSchema),
  keyEnvelopeMs: z.number().nonnegative().nullable(),
});
export const workerMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("progress"), checks: z.array(checkSchema) }),
  z.object({ kind: z.literal("complete"), report: reportSchema }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);
export const startSchema = z.object({ token: z.string().min(1) });
export type P03Check = z.infer<typeof checkSchema>;
export type P03Report = z.infer<typeof reportSchema>;
export type WorkerMessage = z.infer<typeof workerMessageSchema>;
