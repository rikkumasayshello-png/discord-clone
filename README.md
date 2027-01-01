# Nova

Nova is a full-stack, real-time community chat app for desktop web and mobile (Capacitor), built as a feature-complete alternative to mainstream chat apps.

**Live app:** <https://discord-clone-t9br.onrender.com> (Render free plan; the first request after a pause can take about a minute to wake the service).

It ships:

- **Web**: React 18 + TypeScript + Vite + Tailwind + Zustand + react-virtuoso
- **API**: Node 20 + Express + Socket.IO (Redis adapter) + Prisma + PostgreSQL
- **Voice**: WebRTC signaling over Socket.IO (mesh) + optional LiveKit SFU token endpoint
- **Storage**: local disk by default, S3/MinIO when configured
- **Mobile**: Capacitor wrapper (`apps/mobile`) for the same web build; installable PWA with service worker and manifest

## Repository layout

```
apps/
  api/       Express + Socket.IO + Prisma (PostgreSQL) + Redis  — port 4000
  web/       React + Vite client                                — port 3000
  mobile/    Capacitor wrapper for iOS / Android
packages/
  shared/    Types, permission bitfield + resolvers, markdown parser, emoji data, constants
e2e/         Playwright end-to-end specs
```

## Quick start

Requirements: Node 20+, PostgreSQL 14+ and (optionally) Docker for Redis / MinIO / LiveKit.

```bash
# 1. Install dependencies (npm workspaces)
npm ci

# 2. Start infrastructure
docker compose up -d          # postgres, redis, minio, livekit (or use your own)

# 3. Configure environment
cp .env.example .env          # defaults match docker-compose

# 4. Create the schema and seed demo data
npm run db:generate
npm run db:migrate            # applies apps/api/prisma/migrations (or: npm run db:push)
npm run db:seed               # creates missing demo data and the Nova Owner account (safe: keeps existing accounts/data)

# 5. Run the API (port 4000) and web app (port 3000)
npm run dev
```

Open <http://localhost:3000>.

### Demo accounts (created by the seed)

| Login | Password | Notes |
| --- | --- | --- |
| `alice@example.com` (or `alice`) | `password123` | Owner of the demo server |
| `bob@example.com` (or `bob`) | `password123` | Moderator |
| `carol@example.com` (or `carol`) | `password123` | Member |

The seed also creates the **Nova Community** server (roles, 20+ channels, emoji, message history, reactions, pinned messages, a thread, an AutoMod rule, friends and a DM). Invite code: `nova` → `http://localhost:3000/invite/nova`.

### Nova Owner account (PLATFORM_OWNER)

The real platform-owner account is created once by the seed (or by `npm run owner:reset`) and is **never overwritten by later seeds or deploys**:

- Login: `rikkuma` (or `owner@nova.local`)
- Password: the owner password chosen for this account (set in the seed via `NOVA_OWNER_PASSWORD`, default `silvestre20150817`). Change it in User Settings at any time.
- 2FA: off by default for this account; enable it in User Settings → My Account.
- Tier: `PLATFORM_OWNER` — above server owner > admin > roles > @everyone. Resolved centrally in `apps/api/src/permissions.ts` (`getMemberContext`, `channelPermissions`, `canActor`, `canActOnMember`).
- The owner can open every server (even servers it never joined), appears in every member list with a crown and "Owner" badge, bypasses overwrites/slowmode/locks, and can not be banned, kicked, timed out, disabled, deleted or stripped of roles.
- **Owner Console**: crown button at the bottom of the server rail (only visible to the owner). Sections: Overview, Users, Servers (spectate / rename / transfer / delete), Messages (global search, single delete, bulk purge), Moderation (global ban list), Audit Log (append-only, with actor/target/before-after diff/IP) and System (broadcast to all clients, maintenance mode, DB check).
- Destructive owner actions require a fresh **re-auth** (password + 2FA when 2FA is enabled) → short-lived `x-nova-reauth` token.
- Lost access? Run:

```bash
npm run owner:reset           # sets a new random owner password, clears 2FA and revokes owner sessions
```

On every deploy the service runs `prisma migrate deploy`. Migration `20270101000000_owner_rikkuma_username_unique` sets the owner account to `rikkuma`, stores usernames in lowercase, adds a unique index on `lower(username)` (one account per username, ignoring letter case) and revokes old owner sessions. `npm run db:seed` is non-destructive: it only creates what is missing, so existing accounts and data stay as they are across updates.

> Usernames are unique regardless of letter case: `Rikkuma`, `rikkuma` and `RIKKUMA` are the same username and only one account can hold it.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API + web dev servers together (API on :4000, Vite on :3000). |
| `npm run build` | Typecheck + production build for shared, API (`tsup` → `apps/api/dist`) and web (`vite build` → `apps/web/dist`). |
| `npm start` | Run the built API; it serves `apps/web/dist` as well, so one process hosts the app. |
| `npm run typecheck` | `tsc --noEmit` across shared, API and web. |
| `npm run db:generate` / `db:push` / `db:migrate` / `db:migrate:dev` | Prisma client + schema commands. |
| `npm run db:seed` | Create missing demo data and the Nova Owner account; keeps existing accounts and data. |
| `npm run owner:reset` | Restore the Nova Owner password and clear its 2FA. |
| `npm run test:unit` | Unit tests for the permission resolver, owner-tier precedence and markdown parser. |
| `npm run e2e` / `npm run e2e:install` | Playwright specs / download Chromium. |

## Mobile (iOS + Android via Capacitor) and PWA

The mobile app is the same web build wrapped with Capacitor (`apps/mobile/capacitor.config.ts`).

```bash
npm run build
cd apps/mobile
npm install
npx cap add ios && npx cap add android      # first time only (Xcode / Android Studio)
npx cap sync
npx cap run ios                             # or: npx cap run android
```

- The web build registers `/sw.js` (app-shell cache + offline navigation fallback) and links `/manifest.webmanifest` (installable PWA, standalone display, icons, theme color).
- Phone layout (<768px): bottom tab bar (Servers / Messages / Friends / You), drawer for servers and channels, safe-area padding.
- Tablet (768–1279px): 72px server rail + 220/240px channel column + chat stay on screen; member list is a toggleable drawer.
- Desktop (≥1280px): 72px rail, 240px channel column, chat, 240px member list.

## Environment variables

See `.env.example` for the full list. Key ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port. |
| `WEB_ORIGIN` | `http://localhost:3000` | CORS + cookie origin for the web app. |
| `PUBLIC_URL` | `http://localhost:4000` | Base URL for absolute links / OAuth callbacks. |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/nova` | PostgreSQL connection. |
| `REDIS_URL` | `redis://localhost:6379` | Socket.IO adapter + cache; in-memory fallback when empty/unreachable. |
| `JWT_SECRET` | — | Signs access tokens and owner re-auth tokens. |
| `UPLOAD_DIR` | `./apps/api/uploads` | Local upload folder. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_URL` | — | Switch uploads to S3/MinIO. |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | — | Enables LiveKit SFU tokens from `/api/voice/token`. |
| `GOOGLE_CLIENT_ID/SECRET`, `APPLE_*` | — | Optional OAuth login callbacks. |
| `TENOR_API_KEY`, `GIPHY_API_KEY` | — | Optional GIF search providers. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | — | Optional Web Push keys. |
| `DISABLE_RATE_LIMIT` | `false` | Set `true` for automated tests. |

## API overview

All routes are under `/api`. Auth uses httpOnly cookies (`dc_token`, `dc_refresh`).

- **Auth** `/api/auth`: `register`, `login`, `login/mfa`, `logout`, `refresh`, `me`, OAuth.
- **Users** `/api/users`: profile, avatar/banner, password, force-password, settings, sessions, 2FA, connected accounts, notifications, friends, bootstrap, user search.
- **Guilds** `/api/guilds`: CRUD, discoverable, channels, roles, emojis, stickers, sounds, invites, members, bans, audit logs, AutoMod, vanity URL, templates, boosts.
- **Invites** `/api/invites`, **Channels** `/api/channels`, **Messages** `/api/channels/:id/messages`, **Search** `/api/search`, **Uploads** `/api/upload/attachments`, **Voice** `/api/voice`, **Health** `/api/health`.
- **Owner Console** `/api/owner` (platform owner only): `reauth`, `overview`, `users`, `guilds`, `messages`, `bans`, `audit-logs`, `system/{broadcast,maintenance}`.

## Testing

- **Unit tests** (`npm run test:unit`): permission resolver precedence, channel overwrite rules, private channel visibility, markdown (bold/italic/underline/strike/spoiler, code, masked links, mentions, timestamps, escaping, code blocks, quotes, lists).
- **Playwright E2E** (`e2e/`): register, login, create server/channel, messaging, reactions, replies, upload, edit/delete, voice join. Run with the stack up: `npm run e2e:install && npm run e2e` (set `E2E_BASE_URL` to target another URL).
- See `BUGS.md` for the bug ledger.

## Docker Compose services

`docker compose up -d` starts:

- **postgres** `localhost:5432` — `postgres`/`postgres`, database `nova`
- **redis** `localhost:6379`
- **minio** `localhost:9000` (S3) / `localhost:9001` (console, `minioadmin`/`minioadmin`), bucket `nova`
- **livekit** `localhost:7880` / `7881` / `7882` — dev key `devkey`, secret `secret`

Production image: `docker build -t nova .` and run with `DATABASE_URL`, `JWT_SECRET`, etc. (`docker-entrypoint.sh` runs `prisma migrate deploy`, optional `SEED_DATABASE=true`, then `node apps/api/dist/index.js`).

## Known limitations

These gaps are real and were not hidden:

- **Voice media path**: the browser uses a peer-to-peer WebRTC mesh (audio, camera, screen share) with signaling over Socket.IO. The LiveKit token endpoint exists, but the LiveKit SFU media path is not wired into the client, and there is no TURN server.
- **Push notifications**: subscriptions are stored and a minimal `push` handler exists in the service worker; the server does not send Web Push/FCM messages yet. In-app desktop notifications use the Notification API.
- **OAuth buttons / GIF picker**: Google/Apple callback routes exist but the login UI has no OAuth buttons; Tenor/Giphy keys are read but the composer has no GIF tab.
- **Native builds**: Capacitor config and PWA assets are included; iOS/Android projects were not compiled here (no Xcode/Android SDK).
- **Scheduled messages / reminders**: schema and API surface only; no delivery loop.
- **Owner Console scope**: Users, Servers (spectate, rename, transfer, delete), Messages (search/delete/purge), global bans, audit log, broadcast, maintenance mode are implemented. Content managers (global emoji/stickers/sounds/templates/feature flags), global timeouts, the report queue, soft-delete restore bin, export, per-server "Owner" settings tab, "View as" impersonation and owner read-only mode are not implemented yet.
- **Text-only emoji images in seed**: custom emoji names exist in seed data without bitmap files (names are usable via `:name:`).
