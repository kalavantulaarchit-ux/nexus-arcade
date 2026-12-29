# Nexus Arcade

A browser gaming platform with 12 games, including **Dropzone: Last Light**, a server-authoritative 3D battle royale.
There are no npm dependencies and no build step for local use.

## Run it on your computer

1. Install Node.js 22.13 or newer from https://nodejs.org
2. In this folder run `npm start`
3. Open http://localhost:3000

**Play with someone on the same Wi-Fi:** find your computer's local IP address (`ipconfig` on Windows, `ifconfig` on macOS)
and have them open `http://THAT-ADDRESS:3000`. Allow Node through the firewall if asked. Create a private lobby and send them the code.

## Put it online

Two parts are needed. **Vercel hosts the website. An always-on host runs the game server**, because matches live in the
server's memory and the accounts are in a file on its disk.

### 1. Put the code on GitHub
Create an empty repository, then in this folder:

    git init && git add . && git commit -m "Nexus Arcade" && git branch -M main
    git remote add origin https://github.com/YOU/nexus-arcade.git && git push -u origin main

### 2. Game server (Render shown here)
1. On https://render.com choose **New > Blueprint** and pick the repository. It reads `render.yaml`.
2. When asked for `ALLOWED_ORIGINS`, enter any placeholder for now.
3. Wait for the deploy, then copy the address, for example `https://nexus-game.onrender.com`.

`render.yaml` asks for a paid instance with a disk. Render's free tier also works for trying it out (remove the `disk` block
and `DATA_DIR`, set `plan: free`), but **all accounts and statistics are erased** whenever it sleeps or restarts,
and it sleeps after 15 minutes without traffic, taking about a minute to wake. See https://render.com/docs/free

Any host that runs Node or the included `Dockerfile` with a persistent volume also works. Run **one** instance only.

### 3. Website (Vercel)
1. On https://vercel.com choose **Add New > Project** and import the same repository.
2. Add the environment variable `GAME_SERVER_URL` = your game server address (no trailing slash).
3. Deploy and copy the website address, for example `https://nexus-arcade.vercel.app`.

### 4. Connect them
In Render, set `ALLOWED_ORIGINS` to the website address exactly (`https://nexus-arcade.vercel.app`) and redeploy.
Vercel preview deployments have other addresses, so add them too if you want live play there.

The game server also serves the whole site by itself, so you can skip Vercel and share the Render address.

## Settings (environment variables of the game server)
| Name | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Listening port |
| `DATA_DIR` | `./data` | Database folder. Back this up |
| `ALLOWED_ORIGINS` | none | Other websites allowed to open the live connection, comma separated |
| `SECURE_COOKIE` | off | Set to 1 behind HTTPS |
| `TRUST_PROXY` | off | Set to 1 behind a hosting proxy |
| `BOT_TARGET` | 16 | Players in a match filled with bots (maximum 24) |
| `BOT_GRACE` | 30 | Seconds before bots start shooting |
| `LOBBY_SECONDS` | 20 | Public lobby wait once two players have joined |

## Tests
`npm test` runs the combat tests and the server tests (accounts, sockets, matchmaking, a two-client match).

## Layout
`server/` backend · `shared/` rules used by both sides · `public/` website, 3D client and games

## Known limits
- Single-player scores are reported by the browser, so a determined cheater can fake them. Battle royale and Light Trails results are decided by the server.
- The server is one process. Running several would need a shared store and match routing.
- No password reset or chat moderation. Add both before opening it to the public.
- The network code is a small built-in WebSocket layer rather than Socket.IO, and the 3D renderer is custom WebGL 2 rather than Three.js.
