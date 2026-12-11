export const MOBILE_CLIENT_HEADER = "x-keyora-client";
export const MOBILE_CLIENT_VALUE = "mobile";

/** 无需登录即可访问的公开认证端点（移动端白名单）。 */
export const MOBILE_PUBLIC_AUTH_PATHS = new Set([
  "/sign-in/email",
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
  "/email-otp/reset-password",
]);

export function hasBearerAuthorization(headers: Headers): boolean {
  const authorization = headers.get("authorization");
  return (
    typeof authorization === "string" &&
    /^bearer\s+\S+/i.test(authorization.trim())
  );
}

export function isMobileClientRequest(headers: Headers): boolean {
  return (
    headers.get(MOBILE_CLIENT_HEADER) === MOBILE_CLIENT_VALUE &&
    !headers.has("origin") &&
    !headers.has("cookie") &&
    !headers.has("sec-fetch-site") &&
    !headers.has("sec-fetch-mode")
  );
}

export function isAllowedMutationRequest(input: {
  headers: Headers;
  authOrigin: string;
  allowMobileSignIn?: boolean;
}): boolean {
  const { headers, authOrigin, allowMobileSignIn = false } = input;
  if (headers.get("sec-fetch-site") === "cross-site") return false;
  if (headers.has("origin")) {
    return headers.get("origin") === authOrigin;
  }
  if (headers.has("cookie")) return false;
  if (headers.has("sec-fetch-site") || headers.has("sec-fetch-mode")) {
    return false;
  }
  if (hasBearerAuthorization(headers)) return true;
  if (allowMobileSignIn && isMobileClientRequest(headers)) return true;
  return false;
}
