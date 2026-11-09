import type worker from "../../src/worker/index";

declare global {
  namespace Cloudflare {
    interface Env {
      KEYORA_DB: D1Database;
    }

    interface GlobalProps {
      mainModule: { default: typeof worker };
    }
  }
}
