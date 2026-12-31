# Discord Clone

A full-stack, pixel-accurate Discord desktop + mobile clone built for local development. It reproduces Discord's 2023 refresh look and behavior: `#313338` chat, `#2b2d31` channel column, `#1e1f22` server rail, `#232428` member list, `#5865f2` blurple, the 72px / 240px / flex / 240px desktop grid, and the `gg sans` font stack.

Everything runs locally with no paid services. OAuth, Tenor/Giphy and LiveKit are optional.

## Features

- **Auth**: email or username login, registration, httpOnly JWT cookies with refresh rotation, sessions list / remote logout, TOTP 2FA with backup codes, optional Google/Apple OAuth, optional connected accounts.
- **Servers & channels**: create/join servers (invite code, invite link, template, public discovery), text, voice, stage, forum, announcement, rules and category channels, channel & category permission overwrites, slow mode, NSFW flags, channel locking, invites (age/uses/temporary), vanity URLs, server templates, Audit Log, AutoMod rules (keyword, preset, mention spam, spam), bans, kicks, timeouts, nicknames, per-server profiles, boosts.
- **Roles & expressions**: full Discord permission bitfield (50+ permissions), role colors/hoisting/mentionability, role reordering, custom emoji, stickers and soundboard sounds.
- **Messaging**: virtualized message list (react-virtuoso), edit/delete/bulk delete, replies with jump-to, threads, pins, forwarding, reactions with emoji picker, polls, markdown (bold, italics, underline, strikethrough, spoilers, inline code, code blocks with highlight.js, block quotes, lists, headings, links, custom emoji, `<@user>`, `<@&role>`, `<#channel>`, timestamps), mentions, `@everyone`/`@here`, slash commands (`/shrug`, `/me`, `/spoiler`, `/poll`, `/nick`, `/tts`, `/tableflip`, `/unflip`, `/ping`, `/help`), attachments with image/video/audio previews and dimensions, typing indicators, read state, unread + mention badges, inbox, notification settings, per-channel mute.
- **Direct messages**: 1:1 and group DMs, friends (add/accept/remove/block), friend suggestions, presence, custom status, voice calls with ringing/accept/decline, system DMs.
- **Voice**: WebRTC mesh with signaling over Socket.IO (`voice:signal`), mute/deafen, camera and screen share, speaking indicators, voice states across guilds, stage channels with request-to-speak / audience / speakers, server mute/deafen/move/disconnect, soundboard sounds. LiveKit SFU token endpoint (`/api/voice/token`) when `LIVEKIT_URL` is configured.
- **Realtime**: Socket.IO with Redis adapter, presence, typing, reactions, read state, guild/member/channel/message/voice events.
- **Search**: PostgreSQL full-text search over messages with filters (from, mentions, has, channel, before/after/date ranges).
- **Appearance**: dark / light / sync-with-system themes, cozy / compact display, chat font scaling, reduced motion, member list toggle, avatars toggle, 30 locales with RTL layout support.
- **Mobile**: responsive mobile layout with slide-over navigation, member drawer and bottom-friendly controls. Wrapped for iOS/Android with Capacitor in `apps/mobile`.

## Repository layout

```
apps/
  api/       Express + Socket.IO + Prisma (PostgreSQL) + Redis  — port 4000
  web/       React 18 + TypeScript + Tailwind + Vite + zustand  — port 3000
  mobile/    Capacitor wrapper that ships the web build to iOS/Android
packages/
  shared/    Types, Discord permission bitfield + helpers, markdown parser, emoji data, constants, locales
e2e/         Playwright end-to-end specs
docker-compose.yml   Postgres, Redis, MinIO (S3) and LiveKit for local dev
```

## Quick start

Requirements: Node 20+, PostgreSQL 14+ (Docker Compose provides it), and optionally Docker for Redis / MinIO / LiveKit.

```bash
# 1. Install dependencies (workspaces)
npm install

# 2. Start infrastructure (Postgres + Redis, plus MinIO and LiveKit)
docker compose up -d
#    Or use your own Postgres/Redis and point DATABASE_URL / REDIS_URL at it.

# 3. Configure environment
cp .env.example .env        # defaults work with docker-compose

# 4. Create the schema, generate the Prisma client and seed demo data
npm run db:generate
npm run db:migrate          # applies prisma/migrations (or `npm run db:push` for a quick sync)
npm run db:seed

# 5. Run the API (4000) and web app (3000) together
npm run dev
```

Open <http://localhost:3000>.

### Demo accounts (created by the seed)

| Login | Password | Notes |
| --- | --- | --- |
| `alice@example.com` (or `alice`) | `password123` | Server owner. |
| `bob@example.com` (or `bob`) | `password123` | Member. |
| `carol@example.com` (or `carol`) | `password123` | Member. |

The seed also creates the **Discord Clone Community** server with 8 roles, 26 channels (text, voice, stage, forum, announcement and categories), emoji, message history, reactions, a pinned message, a thread, one AutoMod rule, friends and a DM between Alice and Bob. Invite code: `discord-clone` (link: `http://localhost:3000/invite/discord-clone`).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API + web dev servers together (API `tsx watch` on :4000, Vite on :3000 with proxy for `/api`, `/uploads`, `/socket.io`). |
| `npm run dev:api` / `npm run dev:web` | Run one side only. |
| `npm run build` | Typecheck + production build for shared, API (`tsup` → `apps/api/dist`) and web (`vite build` → `apps/web/dist`). |
| `npm start` | Run the built API (`node apps/api/dist/index.js`). When `apps/web/dist` exists, the API serves it as well, so a single process can host the whole app. |
| `npm run typecheck` | `tsc --noEmit` across shared, API and web. |
| `npm run db:generate` / `db:push` / `db:migrate` / `db:migrate:dev` | Prisma client + schema commands (schema lives at `apps/api/prisma/schema.prisma`). |
| `npm run db:seed` | Wipe and re-seed the database with the demo world. |
| `npm run e2e` / `npm run e2e:install` | Run Playwright specs / download Chromium. |

## Mobile (iOS + Android via Capacitor)

The mobile app is the exact same web build wrapped with Capacitor (`apps/mobile/capacitor.config.ts`).

```bash
npm run build                                   # builds apps/web/dist
cd apps/mobile
npm install                                     # first time only
npx cap add ios && npx cap add android          # first time only (requires Xcode / Android Studio)
npx cap sync                                    # copy the web build + plugins into the native projects
npx cap run ios                                 # or: npx cap run android
# or open the native IDE: npx cap open ios | npx cap open android
```

- Point the app at your API: the web build calls same-origin `/api`, `/uploads` and `/socket.io`. On a device you either (a) set `server.url` in `capacitor.config.ts` to your machine's LAN URL (e.g. `http://192.168.1.20:3000`, served by Vite with `--host`) for development, or (b) build the web app with `VITE_API_PROXY`/reverse-proxy so it is served from the API host (the API serves `apps/web/dist` when present), then set `server.url` to that origin.
- The config sets the status bar, keyboard, splash screen and push notification presentation options to match Discord's dark chrome.
- Native projects (`ios/`, `android/`) are generated by `cap add` and are gitignored.

## Environment variables

See `.env.example` for the full documented list. The important ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port. |
| `WEB_ORIGIN` | `http://localhost:3000` | CORS + cookie origin for the web app. |
| `PUBLIC_URL` | `http://localhost:4000` | Base URL used to build absolute upload URLs when needed. |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/discord` | PostgreSQL connection string. |
| `REDIS_URL` | `redis://localhost:6379` | Socket.IO Redis adapter + cache. The API logs whether Redis is connected; without Redis, Socket.IO falls back to an in-memory adapter (single instance only). |
| `JWT_SECRET` | — | Sign access tokens. Change it for anything beyond local dev. |
| `UPLOAD_DIR` | `./apps/api/uploads` | Local disk uploads (default). |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_URL` | — | When set, uploads go to S3/MinIO instead of local disk (the Compose file creates a public-read `discord-clone` bucket). |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | — | Enables LiveKit SFU tokens from `/api/voice/token`. Without them, voice uses the built-in WebRTC mesh. |
| `GOOGLE_CLIENT_ID/SECRET`, `APPLE_*` | — | Optional OAuth login (callbacks at `/api/auth/oauth/google/callback`, `/api/auth/oauth/apple/callback`). |
| `TENOR_API_KEY`, `GIPHY_API_KEY` | — | Optional GIF search providers. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | — | Optional Web Push for browser notifications. |
| `DISABLE_RATE_LIMIT` | `false` | Set `true` when running automated tests. |

## API overview

All routes are under `/api`. Auth uses httpOnly cookies (`access_token`, `refresh_token`) with `credentials: 'include'`.

- **Auth** `/api/auth`: `register`, `login`, `login/mfa`, `logout`, `refresh`, `me`, OAuth callbacks.
- **Users** `/api/users`: `@me` (GET/PATCH), `@me/avatar`, `@me/banner`, `@me/password`, `@me/settings`, `@me/sessions` (+ logout others), `@me/2fa/setup|enable|disable`, `@me/connected-accounts`, `@me/notifications`, `@me/notification-settings`, `@me/push/*`, friends (`relationships`), `@me/bootstrap`, user lookup, `@me/search`.
- **Guilds** `/api/guilds`: create/list, `discoverable`, `:id` (GET/PATCH/DELETE), `:id/channels`, `:id/roles` (+ reorder), `:id/emojis`, `:id/stickers`, `:id/sounds`, `:id/invites`, `:id/members`, `:id/bans`, `:id/audit-logs`, `:id/automod/rules`, `:id/vanity-url`, `:id/template`, join/discover/boost/events.
- **Invites** `/api/invites`: `:code` (GET preview, POST accept), create via guild/channel.
- **Channels** `/api/channels`: `:id` (GET/PATCH/DELETE), permission overwrites, typing, recipients, calls/ringing, threads.
- **Messages** `/api/channels/:id/messages`: list, send (with attachments, embeds, polls, slash commands), get, edit, delete, bulk-delete, reactions, pins, forward, threads, poll votes.
- **Uploads** `/api/upload/attachments` (multipart `files`).
- **Search** `/api/search?q=...&guild_id=...&channel_id=...&from=...&mentions=...&has=...&before=...&after=...`.
- **Voice** `/api/voice`: `token`, `status`, guild voice states, mute/deafen/move/disconnect, stage speakers.
- **Health** `/api/health`.

Realtime events are delivered over Socket.IO (`/socket.io`) using the session cookies. Presence, typing, messages, reactions, read state, guild/member/channel/voice updates and voice signaling (`voice:join`, `voice:leave`, `voice:state`, `voice:speaking`, `voice:signal`) flow through it.

## Testing (Playwright E2E)

The specs in `e2e/` cover registration, login, creating a server and channel, sending messages, reactions, replies, image upload, message edit/delete and joining a voice channel (with Chromium's fake media devices).

```bash
# with the stack running and the seed loaded:
npm run e2e:install     # downloads Chromium once
npm run e2e             # runs e2e/*.spec.ts against http://localhost:3000
```

Use `E2E_BASE_URL` to target a different web URL. The seed should be loaded before running (`npm run db:seed`); tests create their own uniquely named server/channel/account so they can be re-run safely.

## Docker Compose services

`docker compose up -d` starts:

- **postgres** `localhost:5432` — user/password `postgres`/`postgres`, database `discord`
- **redis** `localhost:6379`
- **minio** `localhost:9000` (S3 API) and `localhost:9001` (console, `minioadmin`/`minioadmin`); `minio-init` creates the public `discord-clone` bucket
- **livekit** `localhost:7880` (ws), `7881` (tcp), `7882/udp` — dev key `devkey`, secret `secret`

## Known limitations and notes

These are the honest gaps in this local build:

- **Voice media path**: the browser client uses a peer-to-peer WebRTC mesh for audio (plus camera and screen share) and exchanges SDP/ICE through Socket.IO. The LiveKit token endpoint is implemented, but the LiveKit SFU media path is not wired into the client; with many participants you should plug in LiveKit's client SDK. A TURN server is not included, so mesh calls across strict NATs may fail.
- **Scheduled messages / reminders**: only the database fields and API surface exist; there is no scheduler or delivery loop yet.
- **Push notifications**: Web Push / FCM subscriptions are stored and a VAPID key endpoint exists, but the server does not yet send pushes; desktop notifications work in-app via the browser Notification API when permission is granted.
- **OAuth**: Google and Apple callback handlers exist, but no "sign in with" buttons are wired in the login UI and no start routes are provided — they require you to add the provider redirect yourself. Connected accounts (Twitch/YouTube/Steam/Spotify/GitHub/Twitter) are stored on the profile and toggled from the profile modal.
- **GIF search**: Tenor/Giphy keys are read from the environment but the picker UI does not include a GIF tab.
- **Soundboard**: sounds can be uploaded/managed in Server Settings, and default notification sounds are synthesized with the Web Audio API; a full soundboard picker in the composer is not implemented.
- **Mobile**: the Capacitor wrapper and responsive layout are included, but the native iOS/Android builds were not compiled or run as part of this work (no Xcode/Android SDK in the build environment). `docker-compose.yml` was written for local use but was not executed in the sandbox where this project was assembled (Docker was unavailable there; Postgres and Redis were run natively instead).
- **E2E**: specs are included in `e2e/`; the Chromium download and full Playwright run were not executed in the sandbox. The core flows were exercised manually against a running stack instead (login, realtime messaging between two sessions, reactions, server settings, channel creation, voice join).
- **Content-Security / production hardening**: cookies are `secure` only when `COOKIE_SECURE=true` or `NODE_ENV=production`; rate limiting is enabled by default and can be disabled for tests with `DISABLE_RATE_LIMIT=true`.
- **Lucide icons** is a dependency of the web app but the UI mostly uses hand-drawn inline SVGs matching Discord's iconography.

## License

For educational and local use. Discord is a trademark of Discord Inc.; this project is not affiliated with Discord.
