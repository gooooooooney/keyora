import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import { clientModuleError } from "./client-boundary-guard.ts";

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? sourceFiles(path)
        : /\.tsx?$/.test(path)
          ? [path]
          : [];
    }),
  );
  return groups.flat();
}

await build({
  entryPoints: await sourceFiles("src/web"),
  bundle: true,
  write: false,
  outdir: "boundary-check",
  platform: "browser",
  format: "esm",
  alias: { "#app-entry": "./src/web/app/production-app.tsx" },
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "keyora-source-boundary",
      setup(plugin) {
        plugin.onLoad({ filter: /\/src\// }, ({ path }) => {
          const error = clientModuleError({ id: path, demo: true });
          return error ? { errors: [{ text: error }] } : undefined;
        });
      },
    },
  ],
});
const configuration = JSON.parse(await readFile("wrangler.jsonc", "utf8"));
for (const binding of [
  "d1_databases",
  "r2_buckets",
  "kv_namespaces",
  "send_email",
  "services",
]) {
  if (binding in configuration)
    throw new Error(
      `P01 must not configure ${binding}. Add it during the approved technical phase.`,
    );
}
console.log("Browser dependency graph and local-only P01 bindings passed.");
