// The public editor's server side: Discord login, and saving link lists to GitHub.
// Discord proves who someone is. ADMIN_DISCORD_IDS decides who may edit, checked on every request.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "../../lib/roblox.mjs";
import { applyEdit } from "../../lib/content.mjs";

const FILE = "https://api.github.com/repos/matetheakhaladze/DuoCore/contents/public/content.json";
const BRANCH = "main";
const SESSION = "__Host-duocore-admin", STATE = "__Host-duocore-state";
const WEEK = 7 * 24 * 3600;

const env = (k) => (process.env[k] ?? "").trim();
const admins = () => env("ADMIN_DISCORD_IDS").split(/[\s,]+/).filter((id) => /^\d{15,22}$/.test(id));
const ready = () => ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "GITHUB_TOKEN"].every(env) && admins().length > 0;

const json = (status, data, headers = {}) => Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
const fail = (status, message) => Object.assign(new Error(message), { status });

const cookie = (name, value, age, sameSite) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=${sameSite}`;
const readCookie = (req, name) => (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// The signing key comes from the Discord secret, so resetting that secret also signs everyone out.
const sign = (text) => createHmac("sha256", createHmac("sha256", env("DISCORD_CLIENT_SECRET")).update("duocore admin session").digest()).update(text).digest("base64url");
const seal = (user) => { const body = Buffer.from(JSON.stringify(user)).toString("base64url"); return `${body}.${sign(body)}`; };
function userOf(req) {
  const [body, mac, extra] = readCookie(req, SESSION).split(".");
  if (!body || !mac || extra !== undefined || !same(mac, sign(body))) return null;
  const user = JSON.parse(Buffer.from(body, "base64url"));
  return user.exp > Date.now() / 1000 ? user : null;
}

const redirect = (to, cookies) => {
  const headers = new Headers({ location: to, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
};

function login(url) {
  const state = randomBytes(24).toString("base64url");
  const to = new URL("https://discord.com/oauth2/authorize");
  to.search = new URLSearchParams({ client_id: env("DISCORD_CLIENT_ID"), response_type: "code", scope: "identify", redirect_uri: `${url.origin}/api/admin/callback`, state });
  return redirect(to.href, [cookie(STATE, state, 600, "Lax")]);
}

async function callback(req, url) {
  const drop = cookie(STATE, "", 0, "Lax");
  const state = url.searchParams.get("state") ?? "", code = url.searchParams.get("code");
  if (!state || !same(state, readCookie(req, STATE)) || !code) return redirect("/admin/?login=failed", [drop]);
  try {
    const discord = async (path, options) => {
      const res = await fetch(`https://discord.com/api/v10/${path}`, { ...options, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Discord ${path} answered ${res.status}`);
      return res.json();
    };
    const token = await discord("oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env("DISCORD_CLIENT_ID"), client_secret: env("DISCORD_CLIENT_SECRET"), grant_type: "authorization_code", code, redirect_uri: `${url.origin}/api/admin/callback` }).toString(),
    });
    const me = await discord("users/@me", { headers: { authorization: `Bearer ${token.access_token}` } });
    if (!/^\d{15,22}$/.test(me.id)) throw new Error("Discord sent no user id");
    const user = { id: me.id, name: String(me.username).replace(/[^\w.]/g, "").slice(0, 32), exp: Math.floor(Date.now() / 1000) + WEEK };
    return redirect("/admin/", [drop, cookie(SESSION, seal(user), WEEK, "Strict")]);
  } catch (e) {
    console.error("[admin] login:", e.message);
    return redirect("/admin/?login=failed", [drop]);
  }
}

async function github(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "site-admin", authorization: `Bearer ${env("GITHUB_TOKEN")}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok) return res.json();
  console.error("[admin] GitHub answered", res.status);
  if (res.status === 409 || res.status === 422) throw fail(409, "Someone else just changed the site. Reload the page, then make your change again.");
  if ([401, 403, 404].includes(res.status)) throw fail(502, "GitHub refused the site's access key. It may have expired.");
  throw fail(502, "GitHub isn't answering. Try again in a minute.");
}
async function readContent() {
  const file = await github(`${FILE}?ref=${BRANCH}`);
  return { sha: file.sha, content: JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) };
}

async function publish(req, user) {
  const text = await req.text();
  if (text.length > 100_000) throw fail(413, "That's too much data.");
  const current = await readContent();
  let edit, next;
  try { edit = JSON.parse(text); next = applyEdit(current.content, edit); } catch (e) { throw fail(400, e instanceof SyntaxError ? "That request isn't valid." : e.message); }
  if (edit.sha !== current.sha) throw fail(409, "Someone else just changed the site. Reload the page, then make your change again.");
  if (JSON.stringify(next) === JSON.stringify(current.content)) return json(200, { sha: current.sha, content: next });
  const saved = await github(FILE, {
    method: "PUT",
    body: JSON.stringify({
      message: `Update site links\n\nPublished from the admin page by Discord user ${user.name} (${user.id})`,
      content: Buffer.from(JSON.stringify(next, null, 2)).toString("base64"),
      sha: current.sha, branch: BRANCH,
    }),
  });
  return json(200, { sha: saved.content.sha, content: next });
}

export default async (req) => {
  const url = new URL(req.url), route = `${req.method} ${url.pathname.replace(/^\/api\/admin\//, "")}`;
  try {
    if (!ready()) return json(503, { error: "The admin page isn't set up yet." });
    // Browsers always send Origin on these methods, so another site can't act for a signed-in admin.
    if (req.method !== "GET" && req.headers.get("origin") !== url.origin) throw fail(403, "Wrong origin");

    if (route === "GET login") return login(url);
    if (route === "GET callback") return await callback(req, url);
    if (route === "POST logout") return json(200, { ok: true }, { "set-cookie": cookie(SESSION, "", 0, "Strict") });

    const user = userOf(req), allowed = !!user && admins().includes(user.id);
    if (route === "GET session") return json(200, { user: user && { id: user.id, name: user.name }, allowed });
    if (!user) throw fail(401, "Log in again to continue.");
    if (!allowed) throw fail(403, "This Discord account isn't an admin.");

    if (route === "GET content") return json(200, await readContent());
    if (route === "PUT content") return await publish(req, user);
    if (route === "GET lookup") {
      try { return json(200, await lookup(url.searchParams.get("kind"), (url.searchParams.get("q") ?? "").slice(0, 300))); }
      catch (e) { throw fail(422, e.message); }
    }
    throw fail(404, "Not found");
  } catch (e) {
    if (!e.status) console.error("[admin]", e);
    return json(e.status ?? 500, { error: e.status ? e.message : "Something went wrong. Try again." });
  }
};
export const config = { path: "/api/admin/*" };
