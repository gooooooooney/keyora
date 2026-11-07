import type { Plugin } from "vite";

export function clientModuleError({
  id,
  demo,
}: {
  id: string;
  demo: boolean;
}): string | undefined {
  const path = id.replaceAll("\\", "/").split("?")[0];
  if (path.includes("/src/worker/"))
    return "Browser code cannot import src/worker. Use the HTTP API.";
  if (
    !demo &&
    (path.includes("/src/adapters/demo/") || path.endsWith("/demo-app.tsx"))
  ) {
    return "Production cannot include demo modules. Use the production entry.";
  }
  return undefined;
}

export function clientBoundaryGuard({ demo }: { demo: boolean }): Plugin {
  return {
    name: "keyora-client-boundary",
    enforce: "pre",
    transform(_code, id) {
      if (this.environment.name !== "client") return;
      const error = clientModuleError({ id, demo });
      if (error) this.error(error);
    },
  };
}
