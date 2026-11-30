export type NetworkLogEntry = {
  id: number;
  timestamp: string;
  method: string;
  url: string;
  status: number | null;
  durationMs: number;
  ok: boolean;
  error?: string;
};

const MAX_LOGS = 30;
let seq = 0;
const logs: NetworkLogEntry[] = [];

export function getNetworkLogs(): NetworkLogEntry[] {
  return [...logs];
}

export function clearNetworkLogs(): void {
  logs.length = 0;
}

function recordLog(entry: Omit<NetworkLogEntry, "id" | "timestamp">): void {
  seq += 1;
  logs.unshift({
    id: seq,
    timestamp: new Date().toISOString().slice(11, 19),
    ...entry,
  });
  if (logs.length > MAX_LOGS) {
    logs.length = MAX_LOGS;
  }
}

function summarizeNetworkError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "请求超时（15 秒无响应）";
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

/**
 * Wraps fetch to record sanitized request diagnostics (method, URL, HTTP status,
 * duration, network error). Never records headers, tokens, or request/response bodies.
 */
export const loggedFetch: typeof fetch = async (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const method = (
    init?.method ??
    (typeof input === "object" && "method" in input ? input.method : "GET")
  ).toUpperCase();
  const startedAt = Date.now();
  try {
    const response = await fetch(input, init);
    recordLog({
      method,
      url,
      status: response.status,
      durationMs: Date.now() - startedAt,
      ok: response.ok,
      ...(!response.ok ? { error: `HTTP ${response.status}` } : {}),
    });
    return response;
  } catch (error) {
    const message = summarizeNetworkError(error);
    recordLog({
      method,
      url,
      status: null,
      durationMs: Date.now() - startedAt,
      ok: false,
      error: message,
    });
    throw new Error(`网络请求失败（${url}）：${message}`);
  }
};

export async function testServerHealth(baseUrl: string): Promise<{
  ok: boolean;
  url: string;
  status: number | null;
  durationMs: number;
  detail: string;
}> {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/health`;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await loggedFetch(url, {
      method: "GET",
      credentials: "omit",
      signal: controller.signal,
      headers: { "x-keyora-client": "mobile" },
    });
    const durationMs = Date.now() - startedAt;
    const text = await response.text();
    return {
      ok: response.ok,
      url,
      status: response.status,
      durationMs,
      detail: response.ok
        ? `连接正常（${durationMs}ms）：${text}`
        : `服务器返回异常状态 HTTP ${response.status}：${text.slice(0, 160)}`,
    };
  } catch (error) {
    return {
      ok: false,
      url,
      status: null,
      durationMs: Date.now() - startedAt,
      detail:
        error instanceof Error
          ? error.message
          : "无法连接到服务器，请检查网络或代理设置。",
    };
  } finally {
    clearTimeout(timer);
  }
}
