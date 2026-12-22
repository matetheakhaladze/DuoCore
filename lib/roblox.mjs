// Turns the links in public/content.json into live Roblox data.
// Shared by the local server and the Netlify function.

const universeCache = new Map(); // placeId -> universeId, never changes

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Roblox drops the odd request under load, so brief failures are retried.
async function rbx(host, path, body) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(host, path, body);
    } catch (e) {
      const permanent = e.status >= 400 && e.status < 500 && e.status !== 429;
      if (permanent || attempt === 2) throw e;
      await wait(300 * 3 ** attempt);
    }
  }
}

async function once(host, path, body) {
  const res = await fetch(`https://${host}.roblox.com/${path}`, {
    method: body ? "POST" : "GET",
    headers: { accept: "application/json", ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw Object.assign(new Error(`Roblox ${host} answered ${res.status}`), { status: res.status });
  return res.json();
}

const idFrom = (value, pattern) => {
  const s = String(value ?? "").trim();
  const m = /^\d+$/.test(s) ? [s, s] : s.match(pattern);
  return m ? Number(m[1]) : null;
};
export const placeIdOf = (v) => idFrom(v, /roblox\.com\/(?:[a-z-]+\/)?games\/(\d+)/i);
export const userIdOf = (v) => idFrom(v, /roblox\.com\/(?:[a-z-]+\/)?users\/(\d+)/i);

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function batched(ids, load) {
  const pages = await Promise.all(chunks(ids, 50).map(load));
  return pages.flatMap((p) => p.data ?? []);
}
// Artwork and votes are nice to have. Losing them must not take the page down.
const optional = (promise) => promise.catch((e) => (console.warn("[roblox]", e.message), []));

async function universeOf(placeId) {
  if (!universeCache.has(placeId)) {
    const { universeId } = await rbx("apis", `universes/v1/places/${placeId}/universe`);
    if (!universeId) return null;
    universeCache.set(placeId, universeId);
  }
  return universeCache.get(placeId);
}

function blurb(text) {
  let lines = String(text ?? "").split("\n")
    .map((s) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, "").replace(/^[\s\-•*·–—]+/, "").replace(/\s+/g, " ").trim())
    .filter((s) => /[\p{L}]{2}/u.test(s) && !s.endsWith(":"));
  const rest = lines.filter((s) => !/welcome to/i.test(s));
  if (rest.length) lines = rest;
  return lines.slice(0, 3).map((s) => (/[.!?…]$/.test(s) ? s : s + ".")).join(" ").slice(0, 220);
}

export async function loadGames(links, previous = []) {
  const placeIds = [...new Set(links.map(placeIdOf).filter(Boolean))];
  for (const g of previous) if (g.universeId) universeCache.set(g.placeId, g.universeId);
  const universes = await Promise.all(placeIds.map((id) => universeOf(id).catch((e) => (console.warn(`[roblox] game ${id}:`, e.message), null))));
  const ids = universes.filter(Boolean);
  if (placeIds.length && !ids.length) throw new Error("Roblox could not resolve any game link");
  if (!ids.length) return [];

  const art = (size, count) => batched(ids, (c) => rbx("thumbnails",
    `v1/games/multiget/thumbnails?universeIds=${c}&countPerUniverse=${count}&defaults=true&size=${size}&format=Webp`));
  const [info, votes, icons, large, small] = await Promise.all([
    batched(ids, (c) => rbx("games", `v1/games?universeIds=${c}`)),
    optional(batched(ids, (c) => rbx("games", `v1/games/votes?universeIds=${c}`))),
    optional(batched(ids, (c) => rbx("thumbnails", `v1/games/icons?universeIds=${c}&size=150x150&format=Webp`))),
    optional(art("768x432", 3)),
    optional(art("480x270", 3)),
  ]);
  const urls = (list, u) => (list.find((t) => t.universeId === u)?.thumbnails ?? []).map((t) => t.imageUrl).filter(Boolean);

  return placeIds.map((placeId, i) => {
    const u = universes[i];
    const prev = previous.find((g) => g.placeId === placeId);
    const g = info.find((x) => x.id === u);
    if (!g) return prev;
    const v = votes.find((x) => x.id === u);
    const total = v ? v.upVotes + v.downVotes : 0;
    const wall = urls(small, u);
    return {
      placeId, universeId: u,
      name: g.name, description: blurb(g.description),
      creator: { id: g.creator?.id, name: g.creator?.name, type: g.creator?.type, verified: !!g.creator?.hasVerifiedBadge },
      playing: g.playing ?? 0, visits: g.visits ?? 0, favorites: g.favoritedCount ?? 0,
      likes: total ? Math.round((v.upVotes / total) * 100) : prev?.likes ?? null,
      genre: g.genre_l2 || g.genre_l1 || "", created: g.created,
      icon: icons.find((x) => x.targetId === u)?.imageUrl || prev?.icon || "",
      thumbnail: urls(large, u)[0] || prev?.thumbnail || "",
      wall: wall.length ? wall : prev?.wall ?? [],
      wallBig: urls(large, u),
    };
  }).filter(Boolean);
}

export async function loadPeople(links, previous = []) {
  const ids = [...new Set(links.map(userIdOf).filter(Boolean))];
  if (!ids.length) return [];
  const [users, bodies, heads] = await Promise.all([
    batched(ids, (c) => rbx("users", "v1/users", { userIds: c, excludeBannedUsers: false })),
    optional(batched(ids, (c) => rbx("thumbnails", `v1/users/avatar?userIds=${c}&size=720x720&format=Webp`))),
    optional(batched(ids, (c) => rbx("thumbnails", `v1/users/avatar-headshot?userIds=${c}&size=150x150&format=Webp`))),
  ]);
  return ids.map((id) => {
    const prev = previous.find((p) => p.userId === id);
    const u = users.find((x) => x.id === id);
    if (!u) return prev;
    return {
      userId: id, name: u.name, displayName: u.displayName, verified: !!u.hasVerifiedBadge,
      body: bodies.find((x) => x.targetId === id)?.imageUrl || prev?.body || "",
      head: heads.find((x) => x.targetId === id)?.imageUrl || prev?.head || "",
    };
  }).filter(Boolean);
}

export async function loadAll(content, previous = {}) {
  const [games, people] = await Promise.all([
    loadGames(content.games, previous.games),
    loadPeople([...content.team, ...content.partners].map((p) => p.profile), previous.people)
      .catch((e) => (console.warn("[roblox]", e.message), previous.people ?? [])),
  ]);
  // Links that Roblox gave nothing for, so a gap is reported instead of hidden.
  const missing = content.games.filter((link) => !games.some((g) => g.placeId === placeIdOf(link)));
  if (missing.length) console.warn("[roblox] no data for:", missing.join(", "));
  return { fetchedAt: new Date().toISOString(), games, people, missing };
}

// Editor helper: accepts a game link, a profile link, or a bare @username.
export async function lookup(kind, text) {
  const value = String(text).trim();
  if (kind === "game") {
    if (!placeIdOf(value)) throw new Error("That isn't a Roblox game link. Open the game's page and copy the address, like roblox.com/games/123456.");
    const [game] = await loadGames([value]);
    if (!game) throw new Error("Roblox has no game at that link.");
    return { link: `https://www.roblox.com/games/${game.placeId}`, game };
  }
  let id = userIdOf(value);
  if (!id && /^@?\w{3,20}$/.test(value)) {
    const r = await rbx("users", "v1/usernames/users", { usernames: [value.replace("@", "")], excludeBannedUsers: false });
    id = r.data?.[0]?.id;
    if (!id) throw new Error(`Roblox has no user called ${value}.`);
  }
  if (!id) throw new Error("That isn't a Roblox profile link. Paste one like roblox.com/users/123456/profile, or type a username.");
  const [person] = await loadPeople([String(id)]);
  if (!person) throw new Error("Roblox has no user at that link.");
  return { link: `https://www.roblox.com/users/${id}/profile`, person };
}
