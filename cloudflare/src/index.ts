export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
        if (result?.ok !== 1) {
          return json({ status: "degraded", database: "unavailable" }, 503);
        }
        return json({
          status: "healthy",
          service: "sinma3-school-cinema",
          database: "connected",
          runtime: "cloudflare-workers",
        });
      } catch {
        return json({ status: "degraded", database: "unavailable" }, 503);
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return json(
        {
          error: "API migration in progress",
          message: "This endpoint has not been migrated from the Node.js server yet.",
        },
        501,
      );
    }

    return env.ASSETS.fetch(request);
  },
};
