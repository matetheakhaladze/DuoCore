const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const full = (n) => Number(n || 0).toLocaleString("en-US");
const short = (n) => {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size) {
    const x = n / size;
    return (x >= 100 ? Math.floor(x) : Math.floor(x * 10) / 10) + unit;
  }
  return String(Math.round(n));
};
const gameUrl = (g) => `https://www.roblox.com/games/${g.placeId}`;
const ownerUrl = (c) => (c.type === "Group" ? `https://www.roblox.com/groups/${c.id}` : `https://www.roblox.com/users/${c.id}/profile`);
const userId = (link) => Number(String(link).match(/users\/(\d+)/)?.[1] ?? link);
const getJson = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json();
};

document.documentElement.classList.add("js");
let content, data, sort;

/* ---------- copy ---------- */
function applyContent() {
  const s = content.studio, set = (sel, fn) => $$(sel).forEach(fn);
  set("[data-name]", (e) => (e.textContent = s.name));
  set("[data-hero-title]", (e) => (e.textContent = s.heroTitle));
  set("[data-hero-text]", (e) => (e.textContent = s.heroText));
  set("[data-copyright]", (e) => (e.textContent = s.copyright));
  set("[data-discord]", (e) => (e.href = s.discord));
  set("[data-discord-text]", (e) => (e.textContent = s.discord.replace(/^https?:\/\//, "")));
  set("[data-group]", (e) => (s.robloxGroup ? (e.href = s.robloxGroup) : (e.hidden = true)));
  if (s.email) set("[data-email]", (e) => { e.hidden = false; e.href = `mailto:${s.email}`; $("span", e).textContent = s.email; });
  $("[data-about-heading]").textContent = content.about.heading;
  $("[data-about-paragraphs]").innerHTML = content.about.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("");
  $("#pillars").innerHTML = content.about.pillars.map((p, i) =>
    `<div class="pillar reveal" style="--d:${i * 0.08}s"><h3>${icon(p.icon)}${esc(p.title)}</h3><p>${esc(p.text)}</p></div>`).join("");
}

/* ---------- numbers ---------- */
const shown = new Map();
function count(el, to) {
  const from = shown.get(el) ?? 0, suffix = el.dataset.suffix ?? "", t0 = performance.now();
  if (from === to) return;
  shown.set(el, to);
  const run = (el._run = {});
  const step = (now) => {
    if (el._run !== run) return;
    const t = Math.min(1, Math.max(0, (now - t0) / 1400));
    el.textContent = short(from + (to - from) * (1 - (1 - t) ** 4)) + suffix;
    if (t < 1) requestAnimationFrame(step);
  };
  step(t0);
  requestAnimationFrame(step);
}
function renderStats() {
  const sum = (k) => data.games.reduce((n, g) => n + (g[k] || 0), 0);
  const values = { visits: sum("visits"), games: content.games.length, favorites: sum("favorites") };
  $$("[data-stat]").forEach((el) => count(el, values[el.dataset.stat]));
}

/* ---------- sections ---------- */
function renderWall() {
  // One image from every game first, then each game's extra art, so neighbours differ.
  const art = [0, 1, 2].flatMap((i) => data.games.map((g) => g.wall?.[i] && { src: g.wall[i], big: g.wallBig?.[i] })).filter(Boolean);
  if (!art.length) return;
  const n = innerWidth / innerHeight >= 2 && innerWidth >= 1800 ? 4 : 3; // ultrawide screens get a fourth column
  const cols = Array.from({ length: n }, () => []);
  for (let i = 0; i < Math.max(Math.ceil(art.length / n) * n, n * 6); i++) cols[i % n].push(art[i % art.length]);
  const wall = $("#wall");
  wall.style.setProperty("--cols", n);
  wall.innerHTML = cols.map((c) => `<div class="wall__col">${[...c, ...c].map((a) => `<img ${a.big ? `srcset="${esc(a.src)} 480w, ${esc(a.big)} 768w" sizes="(max-width: 860px) 50vw, ${Math.round(78 / n)}vw"` : ""} src="${esc(a.src)}" alt="" decoding="async">`).join("")}</div>`).join("");
  const first = $("img", wall), ready = () => wall.classList.add("is-ready");
  first.complete ? ready() : (first.onload = first.onerror = ready);
}
function renderMarquee() {
  const row = data.games.map((g) => `<a href="${gameUrl(g)}" target="_blank" rel="noopener" tabindex="-1"><img src="${esc(g.icon)}" alt="" width="38" height="38"><span><b>${esc(g.name)}</b>${short(g.visits)} visits</span></a>`).join("");
  $("#marquee").innerHTML = row + row;
}
const person = (p) => data.people.find((x) => x.userId === userId(p.profile)) ?? { displayName: "Roblox user", name: "" };
const nameTag = (u) => `<span class="name">${esc(u.displayName)}${u.verified ? icon("verified") : ""}</span>`;
function renderPeople() {
  // Pick a column count that never strands one person on a row of their own.
  const n = content.team.length;
  $("#team").style.setProperty("--cols", n <= 4 ? Math.max(n, 2) : n % 4 === 1 || n % 3 === 0 ? 3 : 4);
  $("#team").innerHTML = content.team.map((p, i) => {
    const u = person(p);
    return `<a class="member reveal" style="--d:${i * 0.08}s" href="${esc(p.profile)}" target="_blank" rel="noopener">
      <div class="member__stage">${u.body ? `<img src="${esc(u.body)}" alt="${esc(u.displayName)}'s Roblox avatar" loading="lazy" width="720" height="720" style="width:auto">` : ""}</div>
      <div class="member__text">${nameTag(u)}<div class="handle">@${esc(u.name)}</div><div class="role">${esc(p.role)}</div><span class="visit">View Roblox profile ${icon("external")}</span></div></a>`;
  }).join("");
  $("#partners").innerHTML = content.partners.map((p, i) => {
    const u = person(p);
    return `<a class="partner reveal" style="--d:${i * 0.08}s" href="${esc(p.profile)}" target="_blank" rel="noopener">
      <img src="${esc(u.head)}" alt="" loading="lazy" width="76" height="76"><div>${nameTag(u)}<span class="handle">@${esc(u.name)}</span></div></a>`;
  }).join("");
}

/* ---------- games ---------- */
const sorted = () => [...data.games].sort({
  playing: (a, b) => b.playing - a.playing || b.visits - a.visits,
  visits: (a, b) => b.visits - a.visits,
  newest: (a, b) => new Date(b.created) - new Date(a.created),
}[sort]);

// 12-column widths for any number of games: one lead, two halves, then rows that always fill.
function spans(n) {
  const rest = Math.max(0, n - 3), q = (k) => Array(k).fill(3), top = [12, 6, 6].slice(0, n);
  if (n === 2) return [12, 12];
  const tail = { 0: [], 1: rest === 1 ? [12] : [4, 4, 4, 6, 6], 2: rest === 2 ? [6, 6] : [4, 4, 4, 4, 4, 4], 3: [4, 4, 4] }[rest % 4];
  return [...top, ...q(rest - tail.length), ...tail];
}
function card(g, i, span) {
  const kind = i === 0 ? "game--lead" : span >= 6 ? "game--half" : "";
  const c = g.creator ?? {};
  const rating = g.likes != null
    ? `<span title="Players who liked it">${icon("thumb")}<b data-likes>${g.likes}%</b></span>`
    : `<span title="Favorites">${icon("star")}<b data-favs>${short(g.favorites)}</b></span>`;
  return `<article class="game ${kind} ${g.playing ? "is-live" : ""} reveal" data-id="${g.placeId}" style="--span:${span};view-transition-name:g${g.placeId}">
    <a class="game__art" href="${gameUrl(g)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">
      <img class="glow" src="${esc(g.wall?.[0] || g.thumbnail)}" alt="" loading="lazy"><img class="art" src="${esc(g.thumbnail)}" alt="" loading="lazy"></a>
    <div class="game__body">
      <div class="playing"><span class="dot"></span><span><b data-playing>${full(g.playing)}</b> playing</span></div>
      <h3><a href="${gameUrl(g)}" target="_blank" rel="noopener">${esc(g.name)}</a></h3>
      <div class="by">by <a href="${ownerUrl(c)}" target="_blank" rel="noopener">${esc(c.name)}</a>${c.verified ? icon("verified") : ""}</div>
      ${g.description ? `<p class="desc">${esc(g.description)}</p>` : ""}
      <div class="meta"><span title="${full(g.visits)} visits">${icon("eye")}<span><b data-visits>${short(g.visits)}</b> visits</span></span>${rating}</div>
      <div class="game__end"><span>${esc(g.genre)}</span><a class="play" href="${gameUrl(g)}" target="_blank" rel="noopener" aria-label="Play ${esc(g.name)}">${icon("play")}Play</a></div>
    </div></article>`;
}
function renderGames() {
  const list = sorted(), widths = spans(list.length), grid = $("#grid");
  const seen = new Set($$(".is-in", grid).map((e) => e.dataset.id));
  grid.innerHTML = list.map((g, i) => card(g, i, widths[i])).join("") || `<p class="empty">No games yet. Paste a Roblox link in the editor to add one.</p>`;
  $$(".game", grid).forEach((e) => { if (seen.has(e.dataset.id)) e.classList.add("is-in"); });
  observe();
}
function updateNumbers() {
  for (const g of data.games) {
    const el = $(`[data-id="${g.placeId}"]`);
    if (!el) continue;
    const put = (k, v) => { const e = $(`[data-${k}]`, el); if (e) e.textContent = v; };
    put("playing", full(g.playing)); put("visits", short(g.visits)); put("favs", short(g.favorites));
    if (g.likes != null) put("likes", `${g.likes}%`);
    el.classList.toggle("is-live", g.playing > 0);
  }
}
$("#sort").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !data || b.dataset.sort === sort) return;
  setSort(b.dataset.sort);
  const go = () => { renderGames(); $$(".game").forEach((x) => x.classList.add("is-in")); };
  document.startViewTransition ? document.startViewTransition(go) : go();
});
function setSort(s) {
  sort = s;
  $$("#sort button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.sort === s));
}

/* ---------- motion and navigation ---------- */
const reveal = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add("is-in"); reveal.unobserve(e.target); }
}), { rootMargin: "0px 0px -8% 0px" });
const observe = () => $$(".reveal:not(.is-in)").forEach((e) => reveal.observe(e));

const lenis = window.Lenis && matchMedia("(pointer: fine)").matches ? new Lenis({ lerp: 0.1, autoRaf: true }) : null;
const nav = $("#nav"), links = $("#links"), toggle = $("#toggle");
function menu(open) {
  links.classList.toggle("is-open", open); nav.classList.toggle("is-open", open);
  toggle.setAttribute("aria-expanded", open); toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.style.overflow = open ? "hidden" : "";
}
toggle.addEventListener("click", () => menu(!links.classList.contains("is-open")));
addEventListener("keydown", (e) => { if (e.key === "Escape") menu(false); });
matchMedia("(min-aspect-ratio: 2/1) and (min-width: 1800px)").addEventListener("change", () => data && renderWall());
matchMedia("(max-width: 860px)").addEventListener("change", () => menu(false));
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]'), target = a && $(a.getAttribute("href"));
  if (!target || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  menu(false);
  lenis ? lenis.scrollTo(target, { duration: 1.2 }) : target.scrollIntoView({ behavior: "smooth" });
  history.pushState(null, "", a.hash);
});
new IntersectionObserver(([e]) => nav.classList.toggle("is-stuck", !e.isIntersecting)).observe($("#top-mark"));
const spy = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) $$("#links a[href^='#']").forEach((a) => a.classList.toggle("is-on", a.hash === `#${e.target.id}`));
}), { rootMargin: "-40% 0px -55%" });
$$("main > section").forEach((s) => spy.observe(s));

if (matchMedia("(pointer: fine)").matches) {
  $("#home").addEventListener("pointermove", (e) => {
    $("#wall").style.setProperty("--tx", (e.clientX / innerWidth - 0.5) * 5);
    $("#wall").style.setProperty("--ty", (e.clientY / innerHeight - 0.5) * -4);
  });
  $("#contact").addEventListener("pointermove", (e) => {
    const m = $("#metal"), r = m.getBoundingClientRect();
    m.style.setProperty("--mx", `${e.clientX - r.left}px`); m.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}

/* ---------- live data ---------- */
// Everything except the counters. If this is unchanged, only the numbers are touched.
const shape = (d) => JSON.stringify([d.people, d.games.map((g) => [g.placeId, g.name, g.description, g.thumbnail, g.icon, g.wall, g.likes == null])]);
function show(next, reorder) {
  const rebuild = !data || shape(next) !== shape(data);
  data = next;
  if (rebuild) { renderWall(); renderMarquee(); renderPeople(); }
  rebuild || reorder ? renderGames() : updateNumbers();
  renderStats();
  observe();
}
async function refresh(first) {
  const notice = $("#notice");
  try {
    show(await getJson("api/live"), first);
    notice.hidden = true;
  } catch (e) {
    console.warn("[DuoCore] live data unavailable:", e.message);
    notice.textContent = data ? `Can't reach Roblox right now. Showing numbers from ${new Date(data.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.` : "Can't reach Roblox right now. Try again in a minute.";
    notice.hidden = false;
  }
}

content = await getJson("content.json");
applyContent();
setSort(content.gamesSort);
observe();
await getJson("snapshot.json").then((d) => show(d), () => {});
await refresh(true);
if (location.hash) $(location.hash)?.scrollIntoView();
setInterval(() => document.hidden || refresh(false), Math.max(30, content.refreshSeconds) * 1000);
