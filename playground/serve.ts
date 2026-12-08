// Serves playground/dist on http://localhost:5173 with the headers of
// _headers, so the page is cross-origin isolated as on Cloudflare.
// Usage: bun playground/build.ts && bun playground/serve.ts
import path from "node:path";

const dist = path.join(import.meta.dir, "dist");
const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Referrer-Policy": "no-referrer" };
const server = Bun.serve({
  port: Number(process.env.PORT ?? 5173),
  async fetch(req) {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/\/$/, "/index.html");
    const file = Bun.file(path.join(dist, path.normalize(rel)));
    if (!path.join(dist, path.normalize(rel)).startsWith(dist) || !(await file.exists())) return new Response("not found", { status: 404, headers });
    return new Response(file, { headers });
  },
});
console.log(`playground: http://localhost:${server.port}`);
