# CDrama Media Lens

Track public Weibo actor and official studio pages without a Weibo account, receive alerts for new photo posts, copy direct image links for Discord, and save or share individual photos right from your phone or computer.

## Prerequisites

- **Node.js (LTS recommended)** — includes `npm` automatically. Download it from [nodejs.org](https://nodejs.org/) and run the installer with default settings.
- Confirm installation in a new terminal (Command Prompt, PowerShell, or macOS/Linux Terminal):
  ```bash
  node -v
  npm -v
  ```

## Local Installation & Running

1. Open a terminal in the project folder:
   ```bash
   cd path/to/CDramaMedia
   ```
   *(On Windows, for example: `cd /d F:\Codex\MDL\CDramaMedia`)*

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the app:
   ```bash
   npm run dev
   ```

4. Open your browser to:
   ```
   http://localhost:3000
   ```

## Updating After Pulling New Changes

- If only app code changed, stop the server (`Ctrl+C`) and restart it with `npm run dev` (or refresh your browser).
- If `package.json` changed (for example, when new packages are added), run `npm install` first and then `npm run dev`.

## Production Build

```bash
npm run build
npm run start
```

Type-checking only:

```bash
npm run lint
```

## Installing on Your Phone (Full-Screen Web App)

Open the hosted app URL in your phone's browser (HTTPS is required for home-screen installation):

- **iPhone / iPad (Safari):** Tap **Add to Home Screen** inside the app (or Safari's **Share** button → **Add to Home Screen**). Open **CDrama Lens** from your home screen for full-screen mode without browser bars.
- **Android (Chrome / Edge):** Tap **Install App** inside the app (or the browser menu → **Install app** / **Add to Home screen**).

Inside the photo viewer, tap **Back** (or use your phone's back gesture) to return to the feed. Tap **Save Photo** to open your device's Share / Save Image sheet (or download a single `.jpg` on desktop), or use **Copy Link / Copy All** to copy direct image URLs.

## Optional Environment Variables

Live Weibo tracking, photo loading, and English/Chinese actor & studio discovery work out of the box **without** any API keys.

If you want optional web-search fallback when direct Weibo lookup cannot find an account, copy `.env.example` to `.env` and set:

```env
GEMINI_API_KEY="your_api_key_here"
```

## How Data Is Saved

- **Local mode (default, no sign-in required):** Your tracked actors, latest posts (links and captions only—not image files), and alerts are saved in your browser's `localStorage`. Each refresh replaces an actor's displayed posts with the latest check (up to 6 photo posts per actor), tracks up to 40 seen post IDs per actor to prevent duplicate alerts, and keeps up to the 80 newest alerts. Data stays until you clear browser storage.
- **Google sign-in (optional cloud sync):** Syncs your watchlist and alerts across devices via Firebase Firestore (up to 10 posts saved per check, 20 loaded per actor, and 50 alerts kept).

## Troubleshooting

- **`npm` is not recognized (Windows):** Install Node.js LTS from [nodejs.org](https://nodejs.org/), then close and reopen your terminal so `PATH` updates.
- **Google sign-in says blocked or cancelled:** Make sure popups are allowed, and if running on a custom hostname/domain, add it under **Firebase Console → Authentication → Settings → Authorized domains**. You can always use **Local mode** without signing in.
- **Dependency conflict (`ERESOLVE`):** Pull the latest `package.json` (which uses `esbuild@^0.28.0` to match Vite 8) and run `npm install`.
- **Studio search tips:** You can search in English (e.g., `Hou Minghao's Studio`), Chinese (`侯明昊工作室`), or paste a direct `weibo.com/u/<UID>` link or numeric UID.
