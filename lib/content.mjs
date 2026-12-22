// Checks an edit before it is saved. Only the three link lists can change; other text is kept.
import { placeIdOf, userIdOf } from "./roblox.mjs";

const list = (v, name) => {
  if (!Array.isArray(v) || v.length > 100) throw new Error(`The ${name} list is not valid`);
  return v;
};
const person = (p) => {
  const id = userIdOf(p?.profile);
  if (!id) throw new Error("A profile link is not valid");
  return { profile: `https://www.roblox.com/users/${id}/profile`, role: String(p.role ?? "").replace(/\s+/g, " ").trim().slice(0, 60) };
};

export function applyEdit(content, edit) {
  const games = list(edit?.games, "games").map((g) => {
    if (typeof g !== "string" || !placeIdOf(g)) throw new Error("A game link is not valid");
    return /^https:\/\/www\.roblox\.com\/games\/\d+(\/[\w%.-]{0,200})?$/.test(g) ? g : `https://www.roblox.com/games/${placeIdOf(g)}`;
  });
  if (!games.length) throw new Error("Keep at least one game on the site");
  return { ...content, games, team: list(edit.team, "team").map(person), partners: list(edit.partners, "partners").map(person) };
}
