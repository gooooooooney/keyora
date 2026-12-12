import { z } from "zod";
import { roleSchema } from "./auth";

export const logLevelSchema = z.enum(["info", "warn", "error"]);
export type AdminLogLevel = z.infer<typeof logLevelSchema>;

export const logCategorySchema = z.enum([
  "http",
  "auth",
  "email",
  "cron",
  "admin",
  "error",
]);
export type AdminLogCategory = z.infer<typeof logCategorySchema>;

export const adminOverviewSchema = z.object({
  users: z.object({
    total: z.number().int(),
    active: z.number().int(),
    disabled: z.number().int(),
    pendingDeletion: z.number().int(),
    withVault: z.number().int(),
    superadmins: z.number().int(),
  }),
  sessions: z.object({ active: z.number().int() }),
  vault: z.object({
    totalObjects: z.number().int(),
    totalCiphertextBytes: z.number().int(),
  }),
  logs: z.object({
    total: z.number().int(),
    last24hRequests: z.number().int(),
    last24hErrors: z.number().int(),
    last24hWarnings: z.number().int(),
    lastCronAt: z.number().nullable(),
    lastCronStatus: logLevelSchema.nullable(),
  }),
  rateLimits: z.object({ activeCount: z.number().int() }),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const adminLogEntrySchema = z.object({
  id: z.string(),
  createdAt: z.number(),
  level: logLevelSchema,
  category: logCategorySchema,
  event: z.string(),
  message: z.string(),
  method: z.string().nullable(),
  path: z.string().nullable(),
  status: z.number().nullable(),
  durationMs: z.number().nullable(),
  actorUserId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  targetEmail: z.string().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  detail: z.unknown().nullable(),
});
export type AdminLogEntry = z.infer<typeof adminLogEntrySchema>;

export const adminLogsResponseSchema = z.object({
  items: z.array(adminLogEntrySchema),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
});
export type AdminLogsResponse = z.infer<typeof adminLogsResponseSchema>;

/** /api/v1/admin/logs 的查询参数（HTTP 层为字符串，由 zod coerce 校验）。 */
export const adminLogQuerySchema = z.object({
  level: logLevelSchema.optional(),
  category: logCategorySchema.optional(),
  search: z.string().trim().max(200).optional(),
  since: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type AdminLogQuery = z.infer<typeof adminLogQuerySchema>;

export const adminUserSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  role: roleSchema,
  active: z.boolean(),
  emailVerified: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
  activeSessions: z.number().int(),
  lastSessionAt: z.number().nullable(),
  hasVault: z.boolean(),
  vaultObjectCount: z.number().int(),
  vaultCiphertextBytes: z.number().int(),
  pendingDeletionAt: z.number().nullable(),
});
export type AdminUserSummary = z.infer<typeof adminUserSummarySchema>;

export const adminUsersResponseSchema = z.object({
  users: z.array(adminUserSummarySchema),
});
export type AdminUsersResponse = z.infer<typeof adminUsersResponseSchema>;

export const adminToggleUserActiveSchema = z
  .object({ active: z.boolean() })
  .strict();

export const adminToggleUserActiveResultSchema = z.object({
  userId: z.string(),
  email: z.string(),
  active: z.boolean(),
  revokedSessions: z.number().int(),
});
export type AdminToggleUserActiveResult = z.infer<
  typeof adminToggleUserActiveResultSchema
>;

export const adminRevokeSessionsResultSchema = z.object({
  userId: z.string(),
  email: z.string(),
  revokedSessions: z.number().int(),
});
export type AdminRevokeSessionsResult = z.infer<
  typeof adminRevokeSessionsResultSchema
>;

export const adminRateLimitItemSchema = z.object({
  key: z.string(),
  count: z.number().int(),
  resetAt: z.number(),
});
export type AdminRateLimitItem = z.infer<typeof adminRateLimitItemSchema>;

export const adminRateLimitsResponseSchema = z.object({
  items: z.array(adminRateLimitItemSchema),
});
export type AdminRateLimitsResponse = z.infer<
  typeof adminRateLimitsResponseSchema
>;

export const adminClearRateLimitSchema = z
  .object({
    key: z.string().min(1).max(512).optional(),
    all: z.boolean().optional(),
  })
  .strict();

export const adminClearRateLimitResultSchema = z.object({
  cleared: z.number().int(),
});
export type AdminClearRateLimitResult = z.infer<
  typeof adminClearRateLimitResultSchema
>;

export const adminPurgeLogsSchema = z
  .object({ mode: z.enum(["expired", "all"]) })
  .strict();

export const adminPurgeLogsResultSchema = z.object({
  deletedByAge: z.number().int(),
  deletedByCap: z.number().int(),
  totalDeleted: z.number().int(),
});
export type AdminPurgeLogsResult = z.infer<typeof adminPurgeLogsResultSchema>;

export const adminRunCronResultSchema = z.object({
  ranAt: z.number(),
  logs: adminPurgeLogsResultSchema,
});
export type AdminRunCronResult = z.infer<typeof adminRunCronResultSchema>;
