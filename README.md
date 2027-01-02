# cyex.tv extension

A browser extension (Chrome and Firefox, Manifest V3) that shows emotes, badges and name paints in Twitch and Kick chat. Each provider can be turned off on its own.

- Emotes: cyex.tv, 7TV, BTTV, FFZ
- Badges and paints: cyex.tv's own (badges and name paints from api.cyex.tv, live), cyex deck supporter badges, 7TV, BTTV, FFZ
- Chat features, each with its own switch: see [docs/features.md](docs/features.md) for what's built and what's later

**Sync favorites** (optional, off until you connect) keeps your favorite emotes with your cyex.tv account, so they follow you between browsers. It is the only part of the extension with a sign-in.

Open **Extension → Look** in the settings to choose a theme, adjust corner shapes and set an accent color. The settings button is in the Twitch and Kick top bar.

## Channel dashboard

**Channel estimate** is optional on both sides. Owners enable it on the dashboard. Viewers can enable **Help count channel emotes** in Emotes. The extension checks in with the platform and channel ID. One selected device sends emote IDs and totals about every 22 seconds, without cookies, message text or viewer names. The owner can clear the last 30 UTC days. Offline periods, handoffs and filters can leave gaps.

**This browser** stays separate. Counting starts only when you enable it for a channel at cyex.tv/me/settings/dashboard. Keep live chat open in that browser. One tab at a time reports rendered cyexTV channel emotes to the local extension. The dashboard can read or clear those totals. No message text or viewer identities are stored for this feature. Counts cover the latest 30 UTC days, up to 2,000 distinct emotes per channel per day. Inactive records are pruned on the next update. Clearing stops counting.

## Build

Node 22.12 or newer.

```
npm ci
npm run build        # dist/chrome and dist/firefox, minified (no source maps; see docs/features.md)
npm test
npm run check        # TypeScript
npm run licences     # the licence allow-list
npm run package      # store zips and the source zip in dist/ (see docs/release.md)
```

Load `dist/chrome` with "Load unpacked" on `chrome://extensions` (developer mode), or `dist/firefox/manifest.json` from `about:debugging` → "Load Temporary Add-on".

### Stable and nightly beta

- **Stable** (`npm run build`): the store build, named "cyex.tv", talking to api.cyex.tv.
- **Nightly beta** (`npm run build:beta`, into `dist/chrome-beta` and `dist/firefox-beta`): named "cyex.tv beta" with its own Firefox ID, so it installs next to the stable one. Its version gets a fourth part, the build number (days since 2026/01/01, or `CYEX_TV_BUILD_NUMBER`). The "Nightly beta" workflow builds it from `main` every night and keeps the zips as workflow artifacts for 14 days; nothing is published.
- **Self-reloading test build** (`npm run build -- dev`, into `dist/chrome-dev`, or the folder in `CYEX_TV_DEV_OUT`): the stable extension that reloads itself, and the open Twitch and Kick tabs, a few seconds after each new build. Load it unpacked once, with the browser's developer mode on. For testing only; the other builds have none of this.
- **Local beta**: `CYEX_TV_API=http://localhost:8787 npm run build:beta` builds "cyex.tv beta (local)", which reads cyex.tv emotes, badges and paints from a local API or the website's mock API (`apps/web/dev/mock-api.mjs` in the platform repo) instead of api.cyex.tv. Only `http://localhost`, `http://127.0.0.1` (any port) or an https origin is accepted, and only for beta builds; the stable build never accepts a local address. The mock has no live events socket, so live updates don't arrive in a local beta.

## Layout

- `src/providers/`: one module per emote provider, public APIs only (cyex.tv, 7TV v3, BTTV v3, FFZ v1).
- `src/chat/`: which emote a word means (`EmoteIndex`) and splitting a message into text and emotes (`tokenize`).
- `src/background/`: fetches for content scripts, limited to the providers' API hosts, cached and revalidated with ETags.
- `src/content/`: the content script on Twitch and Kick.
- `src/features/`: the chat features (one module per feature group), run by the content script through the site adapters.
- `src/sites/`: one adapter per site; every selector the extension uses is there.
- `src/options/`: the settings page, drawn from `schema.ts`.
- `scripts/`: the build, the manifests for each browser, the icons (drawn in code), the licence check.

Licence: [AGPL-3.0](LICENSE).

Not affiliated with, endorsed by, or sponsored by Twitch, Kick, 7TV, BetterTTV or FrankerFaceZ.
