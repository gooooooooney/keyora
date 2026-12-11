import { z } from "zod";
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const roleSchema = z.enum(["superadmin", "member"]);
export const accountSessionSchema = z
  .object({
    user: z.object({
      email: z.email(),
      role: roleSchema,
      emailVerified: z.boolean().default(false),
    }),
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
  emailSent: z.boolean(),
  emailError: z.string().optional(),
});
export const resendInviteSchema = z.object({ email: emailSchema }).strict();
export const resendInviteResultSchema = z.object({
  email: z.email(),
  emailSent: z.boolean(),
  emailError: z.string().optional(),
});
export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "验证码为 6 位数字");
export const otpPurposeSchema = z.enum([
  "sign-in",
  "forget-password",
  "email-verification",
]);
export type OtpPurpose = z.infer<typeof otpPurposeSchema>;
export const sendOtpSchema = z
  .object({ email: emailSchema, type: otpPurposeSchema })
  .strict();
export const signInOtpSchema = z
  .object({ email: emailSchema, otp: otpCodeSchema })
  .strict();
export const verifyEmailOtpSchema = z.object({ otp: otpCodeSchema }).strict();
export const resetPasswordOtpSchema = z
  .object({
    email: emailSchema,
    otp: otpCodeSchema,
    newPassword: z.string().min(12).max(128),
  })
  .strict();
export const mobileAuthResultSchema = z.object({
  success: z.literal(true),
  token: z.string().min(1).optional(),
});
