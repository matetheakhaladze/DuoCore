// Run with: npm test. Discord and GitHub are faked, so nothing real is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

Object.assign(process.env, { DISCORD_CLIENT_ID: "1", DISCORD_CLIENT_SECRET: "test-secret", GITHUB_TOKEN: "test-token", ADMIN_DISCORD_IDS: "111111111111111111, 222222222222222222" });
const { default: handler } = await import("../netlify/functions/admin.mjs");
const SITE = "https://duocore.test";
const ADMIN = "111111111111111111", STRANGER = "999999999999999999";

let repo, puts, discordId, discordOk;
const start = () => ({ studio: { name: "DuoCore ✓" }, games: ["https://www.roblox.com/games/1/A-Game"], team: [], partners: [] });
test.beforeEach(() => { repo = { sha: "s1", content: start() }; puts = []; discordId = ADMIN; discordOk = true; });
console.error = () => {};
globalThis.fetch = async (u, o = {}) => {
  const url = String(u);
  if (url.endsWith("oauth2/token")) return discordOk ? Response.json({ access_token: "t" }) : Response.json({}, { status: 400 });
  if (url.endsWith("users/@me")) return Response.json({ id: discordId, username: "some.one" });
  if (url.startsWith("https://api.github.com/")) {
    assert.equal(o.headers.authorization, "Bearer test-token");
    if (o.method !== "PUT") return Response.json({ sha: repo.sha, content: Buffer.from(JSON.stringify(repo.content)).toString("base64") });
    const b = JSON.parse(o.body); puts.push(b);
    if (b.sha !== repo.sha) return Response.json({}, { status: 409 });
    repo = { sha: "s2", content: JSON.parse(Buffer.from(b.content, "base64").toString("utf8")) };
    return Response.json({ content: { sha: repo.sha } });
  }
  throw new Error(`Unexpected request to ${url}`);
};

const call = (method, path, { cookie, origin = SITE, body } = {}) => handler(new Request(`${SITE}/api/admin/${path}`, {
  method, headers: { ...(cookie && { cookie }), ...(origin && { origin }) }, ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
}));
async function signIn(id = ADMIN) {
  discordId = id;
  const first = await call("GET", "login");
  const state = new URL(first.headers.get("location")).searchParams.get("state");
  const back = await call("GET", `callback?code=c&state=${state}`, { cookie: first.headers.getSetCookie()[0].split(";")[0] });
  return { back, cookie: back.headers.getSetCookie().find((c) => c.startsWith("__Host-duocore-admin="))?.split(";")[0] };
}
const edit = (over) => ({ sha: "s1", games: start().games, team: [], partners: [], ...over });

test("login asks Discord for identity only and sets locked-down cookies", async () => {
  const to = new URL((await call("GET", "login")).headers.get("location"));
  assert.equal(to.host, "discord.com");
  assert.equal(to.searchParams.get("scope"), "identify");
  assert.equal(to.searchParams.get("redirect_uri"), `${SITE}/api/admin/callback`);
  const { back } = await signIn();
  assert.equal(back.headers.get("location"), "/admin/");
  const c = back.headers.getSetCookie().find((x) => x.startsWith("__Host-duocore-admin="));
  for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) assert.ok(c.includes(part), part);
});
test("a login that didn't start here, or that Discord refuses, gives no session", async () => {
  for (const [path, cookie] of [["callback?code=c&state=x", undefined], ["callback?code=c&state=x", "__Host-duocore-state=y"], ["callback?code=c&state=", "__Host-duocore-state="], ["callback?error=access_denied&state=x", "__Host-duocore-state=x"]]) {
    const r = await call("GET", path, { cookie });
    assert.equal(r.headers.get("location"), "/admin/?login=failed");
    assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith("__Host-duocore-admin=")));
  }
  discordOk = false;
  assert.equal((await signIn()).cookie, undefined);
});
test("signed-out visitors and non-admins can do nothing", async () => {
  const { cookie } = await signIn(STRANGER);
  assert.deepEqual(await (await call("GET", "session", { cookie })).json(), { user: { id: STRANGER, name: "some.one" }, allowed: false });
  for (const [method, path, body] of [["GET", "content"], ["PUT", "content", edit()], ["GET", "lookup?kind=game&q=1"]]) {
    assert.equal((await call(method, path, { body })).status, 401);
    assert.equal((await call(method, path, { body, cookie })).status, 403);
  }
  assert.equal(puts.length, 0);
});
test("forged, altered and expired sessions are refused", async () => {
  const { cookie } = await signIn(STRANGER);
  const [name, value] = [cookie.slice(0, cookie.indexOf("=")), cookie.slice(cookie.indexOf("=") + 1)];
  const body = (exp) => Buffer.from(JSON.stringify({ id: ADMIN, name: "x", exp })).toString("base64url");
  const key = createHmac("sha256", "test-secret").update("duocore admin session").digest();
  const signed = (b) => `${b}.${createHmac("sha256", key).update(b).digest("base64url")}`;
  const future = Math.floor(Date.now() / 1000) + 999;
  assert.equal((await call("GET", "content", { cookie: `${name}=${signed(body(future))}` })).status, 200); // proves the checks below can pass
  for (const bad of [`${body(future)}.${value.split(".")[1]}`, body(future), `${body(future)}.`, "..", "a.b.c", signed(body(1)), `${signed(body(future))}.x`]) {
    assert.equal((await call("GET", "content", { cookie: `${name}=${bad}` })).status, 401, bad);
  }
});
test("removing someone from the list locks them out at once", async () => {
  const { cookie } = await signIn();
  const list = process.env.ADMIN_DISCORD_IDS;
  process.env.ADMIN_DISCORD_IDS = "222222222222222222";
  try { assert.equal((await call("PUT", "content", { cookie, body: edit() })).status, 403); } finally { process.env.ADMIN_DISCORD_IDS = list; }
});
test("missing settings close the admin page", async () => {
  for (const k of ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "GITHUB_TOKEN", "ADMIN_DISCORD_IDS"]) {
    const v = process.env[k]; process.env[k] = " ";
    try { assert.equal((await call("GET", "session")).status, 503, k); } finally { process.env[k] = v; }
  }
});
test("other websites can't save or log out for an admin", async () => {
  const { cookie } = await signIn();
  for (const origin of ["https://evil.test", null]) {
    assert.equal((await call("PUT", "content", { cookie, origin, body: edit() })).status, 403);
    assert.equal((await call("POST", "logout", { cookie, origin })).status, 403);
  }
  assert.equal(puts.length, 0);
});
test("publishing saves the lists to main and keeps all other text", async () => {
  const { cookie } = await signIn();
  const r = await call("PUT", "content", { cookie, body: edit({ studio: { name: "Hacked" }, games: ["https://www.roblox.com/games/1/A-Game", "https://roblox.com/games/2"], team: [{ profile: "https://www.roblox.com/users/5/profile", role: "  Lead \n Dev ", extra: 1 }] }) });
  assert.equal(r.status, 200);
  assert.equal(puts[0].branch, "main");
  assert.match(puts[0].message, /some\.one \(1{18}\)/);
  assert.deepEqual(repo.content, { studio: { name: "DuoCore ✓" }, games: ["https://www.roblox.com/games/1/A-Game", "https://www.roblox.com/games/2"], team: [{ profile: "https://www.roblox.com/users/5/profile", role: "Lead Dev" }], partners: [] });
});
test("bad edits, stale edits and no-op edits never reach GitHub", async () => {
  const { cookie } = await signIn();
  for (const body of ["{", "null", edit({ games: [] }), edit({ games: ["javascript:alert(1)"] }), edit({ games: "x" }), edit({ team: [{ profile: "nope" }] }), edit({ games: Array(101).fill("https://www.roblox.com/games/1") })])
    assert.equal((await call("PUT", "content", { cookie, body })).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal((await call("PUT", "content", { cookie, body: "x".repeat(100_001) })).status, 413);
  assert.equal((await call("PUT", "content", { cookie, body: edit({ sha: "old" }) })).status, 409);
  assert.equal((await call("PUT", "content", { cookie, body: edit() })).status, 200);
  assert.equal(puts.length, 0);
});
test("a link with hidden markup is reduced to its game number", async () => {
  const { cookie } = await signIn();
  await call("PUT", "content", { cookie, body: edit({ games: ['https://www.roblox.com/games/7/"><script>'] }) });
  assert.deepEqual(repo.content.games, ["https://www.roblox.com/games/7"]);
});
