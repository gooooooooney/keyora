import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render(
        element: HTMLElement,
        options: {
          sitekey: string;
          action: string;
          callback(token: string): void;
          "expired-callback"(): void;
          "error-callback"(): void;
        },
      ): string;
      remove(id: string): void;
    };
  }
}
let script: Promise<void> | undefined;
function load() {
  script ??= new Promise<void>((resolve, reject) => {
    const element = document.createElement("script");
    element.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    element.async = true;
    element.onload = () => resolve();
    element.onerror = () => {
      script = undefined;
      reject(new Error("验证服务未能加载，请刷新重试。"));
    };
    document.head.appendChild(element);
  });
  return script;
}
export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string;
  onToken(token: string): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let id: string | undefined;
    void load()
      .then(() => {
        if (!active || !root.current || !window.turnstile) return;
        id = window.turnstile.render(root.current, {
          sitekey: siteKey,
          action: "login",
          callback: onToken,
          "expired-callback": () => onToken(""),
          "error-callback": () => {
            onToken("");
            setError("安全验证失败，请刷新重试。");
          },
        });
      })
      .catch((error: unknown) => {
        if (active)
          setError(error instanceof Error ? error.message : "验证服务不可用。");
      });
    return () => {
      active = false;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey, onToken]);
  return (
    <>
      <div ref={root} />
      {error && <p role="alert">{error}</p>}
    </>
  );
}
