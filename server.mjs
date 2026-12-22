// Local site and link editor. Listens on this computer only.
import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAll, lookup } from "./lib/roblox.mjs";
import { applyEdit } from "./lib/content.mjs";

const PORT = Number(process.env.PORT) || 4173;
const root = fileURLToPath(new URL(".", import.meta.url));
const pub = join(root, "public");
const contentFile = join(pub, "content.json"), snapshotFile = join(pub, "snapshot.json");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png" };

const readJson = async (f) => JSON.parse(await readFile(f, "utf8"));
async function save(file, data, indent) {
  await writeFile(file + ".tmp", JSON.stringify(data, null, indent));
  await rename(file + ".tmp", file); // never leave a half-written file
}

let last = await readJson(snapshotFile).catch(() => null);
let cachedAt = 0, pending = null;
function live() {
  if (last && Date.now() - cachedAt < 30_000) return last;
  pending ??= readJson(contentFile).then((c) => loadAll(c, last ?? {}))
    .then(async (d) => { last = d; cachedAt = Date.now(); await save(snapshotFile, d); return d; })
    .finally(() => { pending = null; });
  return pending;
}

const json = (res, status, data) => {
  res.writeHead(status, { "content-type": TYPES[".json"], "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let s = "";
  for await (const part of req) { s += part; if (s.length > 200_000) throw new Error("Too large"); }
  return JSON.parse(s);
}
createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? "";
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host)) return json(res, 403, { error: "Local access only" });
    const url = new URL(req.url, `http://${host}`);

    if (url.pathname === "/api/live") {
      try { return json(res, 200, await live()); } catch (e) { return json(res, 502, { error: e.message }); }
    }
    // Same routes as netlify/functions/admin.mjs, without the login: only this computer can connect.
    if (url.pathname === "/api/admin/session") return json(res, 200, { local: true, allowed: true });
    if (url.pathname === "/api/admin/lookup") {
      try { return json(res, 200, await lookup(url.searchParams.get("kind"), url.searchParams.get("q") ?? "")); }
      catch (e) { return json(res, 422, { error: e.message }); }
    }
    if (url.pathname === "/api/admin/content" && req.method === "GET") return json(res, 200, { content: await readJson(contentFile) });
    if (url.pathname === "/api/admin/content" && req.method === "PUT") {
      if (req.headers.origin !== `http://${host}`) return json(res, 403, { error: "Wrong origin" });
      try {
        await save(contentFile, applyEdit(await readJson(contentFile), await body(req)), 2);
        cachedAt = 0;
        return json(res, 200, { ok: true });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }

    let path = decodeURIComponent(url.pathname);
    if (/^\/(edit|admin)\/?$/.test(path)) path = "/admin/index.html";
    if (path === "/") path = "/index.html";
    const file = normalize(join(pub, path));
    if (!file.startsWith(pub + sep)) return json(res, 404, { error: "Not found" });
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
    res.end(data);
  } catch (e) {
    json(res, e.code === "ENOENT" || e.code === "EISDIR" ? 404 : 500, { error: "Not found" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Site    http://localhost:${PORT}\nEditor  http://localhost:${PORT}/edit`));
