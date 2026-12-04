import { createLogger } from "../logger";
import { ALLOWED_ORIGIN, corsHeaders } from "./cors";

const log = createLogger("relayer");

export async function handleRelayer(req: Request, url: URL): Promise<Response | null> {
  // Relayer proxy: forward /relayer/* to channels.openzeppelin.com/* (avoids CORS issues)
  if (url.pathname.startsWith("/relayer/")) {
    // Gate: only allow requests from our own origin (prevents third parties from abusing our API key)
    if (ALLOWED_ORIGIN !== "*") {
      const origin = req.headers.get("origin") ?? "";
      if (origin !== ALLOWED_ORIGIN) {
        return Response.json({ error: "Forbidden" }, { status: 403, headers: corsHeaders });
      }
    }
    const relayerApiKey = process.env.RELAYER_API_KEY;
    if (!relayerApiKey) {
      return Response.json({ error: "Relayer not configured" }, { status: 503, headers: corsHeaders });
    }
    const targetPath = url.pathname.replace(/^\/relayer/, "");
    const targetUrl = `https://channels.openzeppelin.com${targetPath}${url.search}`;
    const proxyHeaders: Record<string, string> = {
      Authorization: `Bearer ${relayerApiKey}`,
    };
    // Forward relevant headers from the original request
    const ct = req.headers.get("content-type");
    if (ct) proxyHeaders["Content-Type"] = ct;
    try {
      const proxyRes = await fetch(targetUrl, {
        method: req.method,
        headers: proxyHeaders,
        body: req.method !== "GET" && req.method !== "HEAD" ? await req.arrayBuffer() : undefined,
      });
      const body = await proxyRes.arrayBuffer();
      const resHeaders: Record<string, string> = { ...corsHeaders };
      const resCt = proxyRes.headers.get("content-type");
      if (resCt) resHeaders["Content-Type"] = resCt;
      return new Response(body, { status: proxyRes.status, headers: resHeaders });
    } catch (err) {
      log.error("Relayer proxy error", { error: (err as Error).message });
      return Response.json({ error: "Relayer proxy failed" }, { status: 502, headers: corsHeaders });
    }
  }
  return null;
}
