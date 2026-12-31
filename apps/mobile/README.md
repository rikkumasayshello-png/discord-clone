# Discord Clone — Mobile (Capacitor)

This workspace wraps the web build (`apps/web/dist`) into native iOS and Android shells with [Capacitor](https://capacitorjs.com/). The UI is identical to the web app, with Discord-style dark chrome for the status bar, splash screen, keyboard and push presentation options.

## Files

- `capacitor.config.ts` — app id `gg.discordclone.app`, app name `Discord`, `webDir: ../web/dist`, dark theme colors, StatusBar/Keyboard/SplashScreen/PushNotifications plugin options.
- `package.json` — Capacitor core/CLI plus the Android/iOS platforms and plugins (`app`, `camera`, `device`, `filesystem`, `haptics`, `keyboard`, `network`, `preferences`, `push-notifications`, `share`, `splash-screen`, `status-bar`).

## Build and run

```bash
# from the repo root
npm install
npm run build                  # typechecks and builds apps/web/dist (and the API)

cd apps/mobile
npm install                    # installs Capacitor and plugins (first time)

npx cap add ios                # creates ios/ (requires macOS + Xcode)
npx cap add android            # creates android/ (requires Android Studio + SDK)

npx cap sync                   # copies apps/web/dist and plugin code into the native projects
npx cap run ios                # build and launch on a simulator/device (or `npx cap open ios`)
npx cap run android            # build and launch on an emulator/device (or `npx cap open android`)
```

After every `npm run build` of the web app, run `npx cap sync` (or `npx cap copy` for assets only) to push the new bundle into the native projects.

`ios/` and `android/` are generated and gitignored.

## Pointing the app at your API

The web app calls same-origin `/api`, `/uploads` and `/socket.io`. A native build has no Vite proxy, so choose one of these:

1. **Development against your machine** — serve the web app from Vite on your LAN (`npm run dev:web` already binds `0.0.0.0:3000`) and tell Capacitor to load that URL by adding to `capacitor.config.ts`:

   ```ts
   server: {
     androidScheme: 'https',
     url: 'http://192.168.1.20:3000', // your computer's LAN IP
     cleartext: true,
   }
   ```

   Cookies are forwarded through the Vite proxy, including Socket.IO WebSocket upgrades.

2. **Serve everything from the API** — the API automatically serves `apps/web/dist` and `/uploads` when the build exists. Run it on your machine (`npm start` after `npm run build`), then set `server.url` to `http://192.168.1.20:4000`. Set `WEB_ORIGIN` / `PUBLIC_URL` in `.env` to that same origin so cookies and CORS match.

For production you would host the API over HTTPS and set `server.url` to that HTTPS origin (no `cleartext`).

## Notes

- The native projects were not generated or compiled in the environment where this project was built (no Xcode / Android SDK / macOS). The configuration and scripts are provided and follow Capacitor 6 conventions.
- Voice/video in the WebView uses WebRTC with the system microphone and camera; the native projects need `NSMicrophoneUsageDescription` / `NSCameraUsageDescription` (iOS) and `RECORD_AUDIO` / `CAMERA` permissions (Android) added when you generate the platforms — Capacitor's camera plugin prompts for these, and for plain `getUserMedia` add them to `Info.plist` / `AndroidManifest.xml`.
- Push notifications: the `@capacitor/push-notifications` plugin is installed and configured for presentation options, but the server does not yet send FCM/APNs pushes (see the root README's known limitations).
