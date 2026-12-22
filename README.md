# DuoCore website

One page: Home, About (team and partners), Games, Contact. Names, art, avatars, player
counts, visits and likes come from Roblox. You only keep a list of links.

## Add or remove games and people

**Online:** open https://duocore.org/admin, log in with Discord, paste Roblox links, press Publish.
Each publish is a commit to `main` naming the Discord user, and Netlify then updates the site.

**On your computer:** run `git pull`, then `npm start` (Node 20 or newer, nothing to install) and open
http://localhost:4173/edit. Changes save to `public/content.json`. Commit and push `main` to publish.

Other text (headline, About, Discord link, email) is in `public/content.json`.

## Admin page setup

Until all four settings exist in Netlify, the admin page stays closed. Never put these values in the repo.

| Netlify environment variable | Value |
| --- | --- |
| `DISCORD_CLIENT_ID` | Discord developer portal, your app, OAuth2, Client ID |
| `DISCORD_CLIENT_SECRET` | Same page, Client Secret (mark as secret) |
| `GITHUB_TOKEN` | Fine-grained token for the `DuoCore` repo only, permission Contents: Read and write (mark as secret) |
| `ADMIN_DISCORD_IDS` | Discord user IDs of the admins, separated by commas |

- In the Discord app, add this OAuth2 redirect: `https://duocore.org/api/admin/callback`
- Set the values for the Production context only, so test deploys can't read them.
- After any change to them, redeploy in Netlify. To remove an admin, delete their ID and redeploy.
- When the GitHub token expires, publishing stops until you replace it. The website itself keeps working.

## How it works

- `public/` is the website. `public/snapshot.json` holds the last known numbers for a fast first paint.
- `lib/roblox.mjs` turns links into live data.
- `netlify/functions/live.mjs` serves that data at `/api/live`, cached for 30 seconds.
- `public/admin/` is the editor. `netlify/functions/admin.mjs` handles its login and saving.
- `server.mjs` is the local site and editor.
- `npm test` checks the admin login and saving rules.

## Going back to the old site

The previous version is tagged `old-site-2026-12`. The quickest way back is Netlify:
Deploys, pick an older deploy, Publish deploy.
