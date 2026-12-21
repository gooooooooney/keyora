/*
 * Keyora 应用外壳 Service Worker（P08 离线访问一期）。
 *
 * 只缓存同源静态外壳资源（HTML、构建产物、字体和图标），让断网时页面
 * 可以打开、密码库 Worker 可以启动。绝不拦截或缓存 /api/* 请求，也不
 * 存取任何密钥、密文快照或明文。密码库密文快照由页面侧 IndexedDB 缓存
 * 模块单独管理（见 src/web/session/snapshot-cache.ts）。
 */
const CACHE_NAME = "keyora-shell-v3";
const NAVIGATION_FALLBACK = "/";

/**
 * 写入缓存前剥掉 Vary 头：预缓存用简化请求取回资源，而页面随后会带
 * Origin/sec-fetch 头再次请求同一 URL，Vary 比对会错误地判定不命中。
 */
function cacheableResponse(response) {
  return response.arrayBuffer().then((body) => {
    const headers = new Headers(response.headers);
    headers.delete("vary");
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

/** 同源静态资源的后台更新写入；返回值只用于忽略后台失败。 */
function updateCache(request, response) {
  if (!response.ok || response.type !== "basic") return Promise.resolve();
  return cacheableResponse(response.clone())
    .then((copy) =>
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)),
    )
    .catch(() => undefined);
}

/** 预缓存首页及构建产物入口：解析首页 HTML 中的同源资源引用逐个缓存。 */
async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  // 首页响应同样剥掉 Vary 头，否则离线导航回退永远无法命中缓存。
  const index = await fetch(NAVIGATION_FALLBACK, { cache: "no-cache" });
  if (index.ok)
    await cache.put(NAVIGATION_FALLBACK, await cacheableResponse(index));
  const cached = await cache.match(NAVIGATION_FALLBACK);
  if (!cached) return;
  const html = await cached.text();
  const paths = new Set();
  for (const match of html.matchAll(/(?:src|href)=["'](\/[^"']+)["']/g)) {
    const path = match[1].split("#")[0].split("?")[0];
    if (!path.startsWith("/api")) paths.add(path);
  }
  await Promise.all(
    [...paths].map(async (path) => {
      try {
        const response = await fetch(path, { cache: "no-cache" });
        if (response.ok)
          await cache.put(path, await cacheableResponse(response));
      } catch {
        // 单个资源预缓存失败不影响外壳其余部分。
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            const copy = await cacheableResponse(response.clone());
            await caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(NAVIGATION_FALLBACK, copy));
          }
          return response;
        })
        .catch(
          async () =>
            (await caches.match(request)) ??
            (await caches.match(NAVIGATION_FALLBACK)) ??
            Response.error(),
        ),
    );
    return;
  }

  // /assets/ 是 Vite 带内容哈希的构建产物：内容不变，Cache-First。
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then(async (response) => {
            await updateCache(request, response);
            return response;
          }),
      ),
    );
    return;
  }

  // 其余同源静态资源（manifest、图标等无哈希路径）：
  // Stale-While-Revalidate——先回缓存，同时后台更新，避免发版后永久陈旧。
  event.respondWith(
    caches.match(request).then(async (hit) => {
      const network = fetch(request)
        .then(async (response) => {
          await updateCache(request, response);
          return response;
        })
        .catch(() => hit ?? Response.error());
      return hit ?? network;
    }),
  );
});
