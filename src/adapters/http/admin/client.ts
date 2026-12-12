import {
  type AdminLogCategory,
  type AdminLogLevel,
  adminClearRateLimitResultSchema,
  adminLogsResponseSchema,
  adminOverviewSchema,
  adminPurgeLogsResultSchema,
  adminRateLimitsResponseSchema,
  adminRevokeSessionsResultSchema,
  adminRunCronResultSchema,
  adminToggleUserActiveResultSchema,
  adminUsersResponseSchema,
} from "../../../contracts/admin";

export type AdminTransportOptions = {
  baseUrl?: string;
  request?: typeof fetch;
};

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

const STATUS_FALLBACKS: Record<number, string> = {
  400: "请求未完成，请检查输入信息。",
  401: "登录状态已失效，请重新登录。",
  403: "没有执行该操作的权限。",
  404: "请求的接口不存在。",
  413: "请求内容过大。",
  429: "操作过于频繁，请稍后重试。",
  503: "管理服务暂不可用，请稍后重试。",
};

async function readServerErrorMessage(
  response: Response,
): Promise<string | null> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object") {
      const message = (data as { error?: { message?: unknown } }).error
        ?.message;
      if (typeof message === "string" && message.trim().length > 0)
        return message;
    }
  } catch {
    // 响应体不是 JSON 或无法解析时回退到状态码文案。
  }
  return null;
}

export type AdminLogsQuery = {
  level?: AdminLogLevel;
  category?: AdminLogCategory;
  search?: string;
  since?: number;
  limit?: number;
  offset?: number;
};

export function createAdminTransport(options: AdminTransportOptions = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? "");
  const request = options.request ?? fetch;

  async function get<T>(
    path: string,
    schema: { parse(input: unknown): T },
  ): Promise<T> {
    const response = await request(`${baseUrl}/api/v1/admin${path}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      const serverMessage = await readServerErrorMessage(response);
      throw new Error(
        serverMessage ??
          STATUS_FALLBACKS[response.status] ??
          "管理数据加载失败，请稍后重试。",
      );
    }
    return schema.parse(await response.json());
  }

  async function post<T>(
    path: string,
    body: unknown,
    schema: { parse(input: unknown): T },
  ): Promise<T> {
    const response = await request(`${baseUrl}/api/v1/admin${path}`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const serverMessage = await readServerErrorMessage(response);
      throw new Error(
        serverMessage ??
          STATUS_FALLBACKS[response.status] ??
          "管理操作未完成，请稍后重试。",
      );
    }
    return schema.parse(await response.json());
  }

  async function getAdminOverview() {
    return get("/overview", adminOverviewSchema);
  }

  function buildLogsQuery(query: AdminLogsQuery): string {
    const params = new URLSearchParams();
    if (query.level) params.set("level", query.level);
    if (query.category) params.set("category", query.category);
    if (query.search) params.set("search", query.search);
    if (query.since !== undefined) params.set("since", String(query.since));
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.offset !== undefined) params.set("offset", String(query.offset));
    const queryString = params.toString();
    return queryString ? `/logs?${queryString}` : "/logs";
  }

  async function getAdminLogs(query: AdminLogsQuery = {}) {
    return get(buildLogsQuery(query), adminLogsResponseSchema);
  }

  async function purgeAdminLogs(mode: "expired" | "all") {
    return post("/logs/purge", { mode }, adminPurgeLogsResultSchema);
  }

  async function getAdminUsers() {
    return get("/users", adminUsersResponseSchema);
  }

  async function setAdminUserActive(userId: string, active: boolean) {
    return post(
      `/users/${encodeURIComponent(userId)}/active`,
      { active },
      adminToggleUserActiveResultSchema,
    );
  }

  async function revokeAdminUserSessions(userId: string) {
    return post(
      `/users/${encodeURIComponent(userId)}/revoke-sessions`,
      {},
      adminRevokeSessionsResultSchema,
    );
  }

  async function getAdminRateLimits() {
    return get("/rate-limits", adminRateLimitsResponseSchema);
  }

  async function clearAdminRateLimit(input: { key?: string; all?: boolean }) {
    return post("/rate-limits/clear", input, adminClearRateLimitResultSchema);
  }

  async function runAdminCronNow() {
    return post("/cron/run", {}, adminRunCronResultSchema);
  }

  return {
    getAdminOverview,
    getAdminLogs,
    purgeAdminLogs,
    getAdminUsers,
    setAdminUserActive,
    revokeAdminUserSessions,
    getAdminRateLimits,
    clearAdminRateLimit,
    runAdminCronNow,
  };
}

const defaultAdminTransport = createAdminTransport();

export const getAdminOverview = defaultAdminTransport.getAdminOverview;
export const getAdminLogs = defaultAdminTransport.getAdminLogs;
export const purgeAdminLogs = defaultAdminTransport.purgeAdminLogs;
export const getAdminUsers = defaultAdminTransport.getAdminUsers;
export const setAdminUserActive = defaultAdminTransport.setAdminUserActive;
export const revokeAdminUserSessions =
  defaultAdminTransport.revokeAdminUserSessions;
export const getAdminRateLimits = defaultAdminTransport.getAdminRateLimits;
export const clearAdminRateLimit = defaultAdminTransport.clearAdminRateLimit;
export const runAdminCronNow = defaultAdminTransport.runAdminCronNow;
