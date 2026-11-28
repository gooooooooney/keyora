import { z } from "zod";
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const roleSchema = z.enum(["superadmin", "member"]);
export const accountSessionSchema = z
  .object({
    user: z.object({ email: z.email(), role: roleSchema }),
    vault: z.literal("locked"),
  })
  .nullable();
export type AccountSession = NonNullable<z.infer<typeof accountSessionSchema>>;
export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const inviteSchema = z.object({ email: emailSchema }).strict();
export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(12).max(128),
  })
  .strict();
export const invitationResultSchema = z.object({
  email: z.email(),
  initialPassword: z.string(),
});
export const mobileAuthResultSchema = z.object({
  success: z.literal(true),
  token: z.string().min(1).optional(),
});
