import { loadAll } from "../../lib/roblox.mjs";

// Reads the link list from this same deploy, so previews and the live site each use their own.
// The CDN keeps each answer for 30 seconds, so Roblox sees one request, not one per visitor.
export default async (req) => {
  try {
    const read = async (file) => {
      const res = await fetch(new URL(`/${file}`, req.url), { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`${file} answered ${res.status}`);
      return res.json();
    };
    const [content, snapshot] = await Promise.all([read("content.json"), read("snapshot.json").catch(() => ({}))]);
    return Response.json(await loadAll(content, snapshot), {
      headers: {
        "cache-control": "public, max-age=0, must-revalidate",
        "netlify-cdn-cache-control": "public, s-maxage=30, stale-while-revalidate=300",
      },
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Live data unavailable" }, { status: 502, headers: { "cache-control": "no-store" } });
  }
};
export const config = { path: "/api/live" };
