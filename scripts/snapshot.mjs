// Saves the current Roblox data so the page paints instantly, even if Roblox is down.
import { readFile, writeFile } from "node:fs/promises";
import { loadAll } from "../lib/roblox.mjs";
const at = (p) => new URL(`../public/${p}`, import.meta.url);
const read = async (p) => JSON.parse(await readFile(at(p), "utf8"));
const data = await loadAll(await read("content.json"), await read("snapshot.json").catch(() => ({})));
await writeFile(at("snapshot.json"), JSON.stringify(data));
console.log(`Saved ${data.games.length} games and ${data.people.length} people`);
