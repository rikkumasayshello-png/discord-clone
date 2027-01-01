# Nova bug ledger

Format: symptom → cause → file → fix → regression test.

## 1. `__underline__` rendered as bold instead of underline
- **Symptom**: Underline markdown (`__text__`) came out bold in rendered messages.
- **Cause**: the shared markdown parser's bold branch accepted both `**` and `__` before the underline branch could run; the underline branch was unreachable.
- **File**: `packages/shared/src/markdown.ts` (`parseInline`).
- **Fix**: bold is now `**` only; `__text__` parses to an underline node. Italic `_` remains single underscore.
- **Regression test**: `apps/api/prisma/unit-tests.ts` → "markdown: bold, italic, underline, strikethrough, spoiler".

## 2. Platform owner got a 500 when opening a server it never joined
- **Symptom**: `GET /api/guilds/:id` returned 500 (`Cannot read properties of undefined (reading 'id')` in `publicUser`) for the Nova Owner account opening a server without a membership row.
- **Cause**: `getFullGuild` built `me` from a pseudo member that had no `.user`; `serializeMember` passed `undefined` into `publicUser`.
- **File**: `apps/api/src/serialize.ts` (`getFullGuild`).
- **Fix**: the pseudo member now uses the platform owner's user record; `serializeMember` gets a valid user and the owner gets full permissions (`me.owner === true`).
- **Regression test**: runtime check script (owner login → bootstrap → `GET /api/guilds/:id` → 200, owner in member list, all permissions) — 40/40 passed; see section "Verification" below.

## 3. Server context menu was missing "Mark as Read" and owner-only actions
- **Symptom**: right-clicking a server had no Mark as Read, Mute/Notification settings, Change Nickname, Transfer Ownership or Owner Actions entries.
- **Cause**: menu was incomplete; no client-side helper to ack every channel of a server.
- **File**: `apps/web/src/components/ServerRail.tsx`.
- **Fix**: added Mark as Read (acks each channel/thread via the existing `read:ack` socket event), Mute Server, Notification Settings, Privacy Settings, Change Nickname, Transfer Ownership and the owner-only `Owner Actions` submenu. Owner Console crown button added at the bottom of the rail.
- **Regression test**: not covered by Playwright (menu is UI-only); verified by typecheck/build.

## 4. Nitro panel layout did not match the spec
- **Symptom**: Nitro/Shop panel showed a centered header and a two-column feature grid; status row and cancel button were not right-aligned at the bottom.
- **Cause**: old layout using `text-center` header and `sm:grid-cols-2`.
- **File**: `apps/web/src/modals/MiscModals.tsx` (`NitroModal`).
- **Fix**: gradient header card, single-column left-aligned checklist with round check marks, bottom row with "Status: …" and the Subscribe / Cancel Subscription button right-aligned.
- **Regression test**: not covered by Playwright; typecheck/build passed.

## 5. Destructive owner endpoints had no re-auth or audit
- **Symptom**: the owner console spec requires password + 2FA re-auth and an append-only audit trail for destructive actions; those did not exist.
- **Cause**: missing feature (new owner tier).
- **Files**: `apps/api/src/routes/owner.ts`, `apps/api/src/platformAudit.ts`, `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261231000000_nova_owner/migration.sql`.
- **Fix**: `requireReauth` middleware validates a 5-minute `x-nova-reauth` JWT issued by `POST /api/owner/reauth` (password + TOTP/backup code); every destructive route writes to `PlatformAuditLog` with actor, action, target, before/after diff and IP. Both the owner tier and audit log are guarded server-side (`requireAuth` + `platformOwner` check), not only hidden in the UI.
- **Regression test**: owner check script → "destructive owner route rejects bad re-auth token", "owner re-auth with password + 2FA issues a token", "owner re-auth rejects a wrong password", "platform audit log records owner actions".

## 6. Old brand naming and copied logo
- **Symptom**: product title, UI strings, package names, images, seed data, docker services and README used the old brand name and logo.
- **Cause**: original scaffold.
- **Fix**: renamed to Nova everywhere (`@nova/*` packages, `nova` DB/bucket/invite, `Nova` UI strings, docker container names, README, title, manifest). Replaced the logo with an original mark (blurple rounded square + white speech-bubble glyph) in `NovaLogo`, `favicon.svg`, `icon-192.svg` and the PWA manifest.
- **Regression test**: grep for the old brand name across `apps packages e2e README.md BUGS.md Dockerfile docker-compose.yml package.json .env.example` returns no matches.

## 7. Username duplicates could differ by letter case, and the seed wiped accounts on update
- **Symptom**: `Clyde` (seed) and a newly registered `clyde` could both exist; running `npm run db:seed` (or `SEED_DATABASE=true`) wiped every account and recreated the owner with a new random login.
- **Cause**: no case-insensitive unique index on usernames; the seed ran `TRUNCATE` on every table.
- **Files**: `apps/api/prisma/migrations/20270101000000_owner_rikkuma_username_unique/migration.sql`, `apps/api/prisma/seed.ts`, `apps/api/src/routes/auth.ts`, `apps/api/src/routes/users.ts`, `apps/api/src/routes/owner.ts`.
- **Fix**: migration lowercases all usernames (collisions get a suffix), adds a unique index on `lower(username)` and sets the owner account to `rikkuma`. Register, profile edit and owner edit return "That username is taken." on duplicates, including races (`P2002`). The seed no longer truncates: it creates only what is missing and keeps existing accounts (including the owner password/2FA).
- **Regression test**: live check — login `rikkuma` succeeds without 2FA; register `Rikkuma` / `ALICE` returns "That username is taken.".

## Known open items (not fixed; tracked honestly)

- Voice uses a WebRTC mesh in the client; the LiveKit SFU media path is not wired up. No TURN server.
- Push notifications: server does not send pushes; only in-app notifications work.
- OAuth login buttons are not in the login UI (callback routes exist).
- GIF picker tab is not in the composer.
- Owner Console extras not yet built: global content managers (emoji/stickers/sounds/templates/feature flags), global timeout, report queue, soft-delete restore bin, JSON/CSV export, per-server Owner tab, "View as" impersonation, owner read-only mode, error log.
- Native iOS/Android builds were not compiled (no Xcode/Android SDK).
- Browser screenshots at 1440/1024/768/390px and the Playwright E2E run were not executed: Chromium downloads but can not start in this sandbox (missing system libraries `libglib-2.0.so.0`, `libnss3`, and no root to install them). Layout verification is limited to build + code inspection in this pass.

## Verification run (this pass)

- `npm run typecheck` — pass (shared, api, web).
- `npm run build` — pass (tsup API bundle + vite web bundle).
- `npm run test:unit` — 14/14 pass (permissions, owner precedence, overwrites, private channels, markdown).
- Runtime owner check against a local PostgreSQL 16 (embedded-postgres, port 55432), migrations applied, seed loaded, API built in production mode and served on :4010 — 40/40 checks pass:
  - owner login requires 2FA → TOTP login succeeds, `platformOwner=true`, `mustChangePassword=true`
  - forced password change works
  - owner sees servers it never joined (`bootstrap.guildIds`), opens them, appears in the member list, has all permissions
  - bad re-auth token rejected (403 `reauth:true`), re-auth with password + TOTP issues token, wrong password rejected
  - server owner (alice) can not ban or timeout the platform owner; non-owner blocked from `/api/owner/*` (403)
  - maintenance mode → normal user gets 503, owner still works, disabled again
  - broadcast returns delivered count; global ban blocks login; unban restores; disable/enable blocks/restores login
  - platform owner account can not be deleted
  - owner renames, force-deletes any server (with re-auth); deleted server returns 404 for its owner
  - owner searches all messages, deletes one with re-auth
  - platform audit log contains `GUILD_DELETE`, `PLATFORM_BAN`, `REAUTH`
- `npm run owner:reset` — pass: resets password, clears 2FA, next login works without 2FA and forces a password change.
- Live `GET /api/health` → `{ok:true,db:true}`; `/` returns 200 with `<title>Nova</title>`; `/manifest.webmanifest`, `/sw.js`, `/favicon.svg`, `/icon-192.svg` all return 200.
