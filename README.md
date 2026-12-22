# DuoCore website

One page: Home, About (team and partners), Games, Contact. Names, art, avatars, player
counts, visits and likes come from Roblox. You only keep a list of links.

## Add or remove games and people

1. Run `npm start` (Node 20 or newer, nothing to install).
2. Open http://localhost:4173/edit and paste Roblox links. Changes save to `public/content.json`.
3. Check http://localhost:4173, then commit and push. Netlify publishes `main`.

The editor runs on your computer only and is not part of the published site.
Other text (headline, About, Discord link, email) is in `public/content.json`.

## How it works

- `public/` is the website. `public/snapshot.json` holds the last known numbers for a fast first paint.
- `lib/roblox.mjs` turns links into live data.
- `netlify/functions/live.mjs` serves that data at `/api/live`, cached for 30 seconds.
- `server.mjs` is the local site and editor.

## Going back to the old site

The previous version is tagged `old-site-2026-12`. The quickest way back is Netlify:
Deploys, pick an older deploy, Publish deploy.
