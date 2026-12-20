import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "#app-entry";
import { Notifications } from "./ui/sonner";
import "./app/styles.css";
import "./app/tailwind.css";
import "./app/vault-layout.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");
createRoot(root).render(
  <StrictMode>
    <App />
    <Notifications />
  </StrictMode>,
);

// 离线应用外壳：只缓存静态资源，让断网时页面能打开并进入离线解锁。
// 开发模式不注册，/api/* 永不经 Service Worker 处理（见 public/sw.js）。
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
