import { normalize, resolve } from "path";
import { corsHeaders } from "./cors";

export async function serveStatic(url: URL): Promise<Response> {
  // Static file serving (production client build)
  const STATIC_DIR = new URL("../../public", import.meta.url).pathname;
  const staticDirWithSep = STATIC_DIR.endsWith("/") ? STATIC_DIR : STATIC_DIR + "/";
  const filePath = url.pathname === "/" ? "/index.html" : url.pathname;
  const resolved = normalize(resolve(STATIC_DIR, "." + filePath));
  if (!resolved.startsWith(staticDirWithSep) && resolved !== STATIC_DIR) {
    return new Response("Not found", { status: 404, headers: corsHeaders });
  }
  const file = Bun.file(resolved);
  if (await file.exists()) {
    return new Response(file);
  }

  // SPA fallback
  const indexFile = Bun.file(STATIC_DIR + "/index.html");
  if (await indexFile.exists()) {
    return new Response(indexFile);
  }

  return new Response("Not found", { status: 404, headers: corsHeaders });
}
