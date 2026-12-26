import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/* En local, /api/* passe par le même code que sur Vercel. Les données vont dans .data/. */
const api = {
  name: "cosmo-api",
  configureServer: (server) => serve(server.middlewares),
  configurePreviewServer: (server) => serve(server.middlewares),
};
function serve(middlewares) {
  let handle;
  middlewares.use(async (req, res, next) => {
    if (!req.url.startsWith("/api/")) return next();
    try {
      handle ||= (await import("./server/routes.mjs")).createApi();
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const r = await handle(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.writeHead(500).end(JSON.stringify({ error: e.message })); }
  });
}

export default defineConfig(({ mode }) => {
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ""))) process.env[k] ??= v;
  return { plugins: [react(), api], build: { target: "es2022" } };
});
