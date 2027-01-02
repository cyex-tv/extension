# Notes for store reviewers

How to rebuild the uploaded package from source, and what the extension does with the network. The listing text is in `docs/store-listing.md`.

## Twitch appearance

The isolated appearance script matches HTTPS pages and frames under twitch.tv, including the Creator Dashboard. It reads the saved corner and accent preferences and attaches or removes a local stylesheet. It does not inspect page content or contact any service. On the main www.twitch.tv page the existing content script handles appearance alongside channel opt-outs. Chat scripts and the page bridge remain limited to top-level www.twitch.tv and kick.com.

## Usercards

On user cards, the picture switch uses the cyex.tv avatar lookup by user ID and 7TV's public cosmetics by user ID, on Twitch also through 7TV's bridge by login. Only the matching account's artwork is used. The site's own picture remains in place when custom pictures fail. Users can disable profile pictures, badges, paints and the 7TV profile link in Users → Usercard. Cross-channel roles and account details still require their optional permissions.

## Additional providers

The Satorino switch requests access to satorino.satos.cc for its public badge feed. The optional 7TV image mirror serves artwork from cdn.lilb.dev. 7TV presence is off by default. Enabling it resolves the signed-in viewer's Twitch or Kick ID through 7tv.io, sends the corresponding 7TV account ID and the channel ID, and scopes private presence to the EventAPI session. After a chat message of your own, public presence can show your cosmetics to other people in chat. No message text is sent. On Firefox the switch also asks for the optional `websiteContent` data consent, and the post is not sent without it.

## Sync favorites

Off until the person presses "Sync favorites" (settings, or the Favorites tab of the emote menu). Nothing else in the extension signs in.

- The background starts a device sign-in (RFC 8628) with api.cyex.tv, opens `https://cyex.tv/activate?code=…` in a tab and waits. The password is typed on cyex.tv only; the extension never sees it.
- The sign-in can read and change the account's favorite emotes and nothing else. Its tokens stay in the background's IndexedDB: not in `storage.local` or `storage.sync`, not in messages to pages or content scripts, not in logs.
- Sent to api.cyex.tv, without cookies: those tokens and the keys of favorite emotes (provider and emote ID, such as `7tv:…`). No emote names or pictures, no chat text, no channel.
- Disconnect signs the session out and forgets the tokens. Favorites stay in the browser. Favorites kept with the account are deleted with the account.

No new host or permission: api.cyex.tv is already in `host_permissions`. On Firefox the button also asks for the optional `authenticationInfo` and `websiteActivity` data consent, from the same click (`askForSync` in `src/permissions.ts`).

## Dashboard on cyex.tv

`dashboard.js` answers only the channel dashboard page (`https://cyex.tv/me/settings/dashboard`): it lets the page read, start, pause or clear the emote totals this browser keeps for your channel. No message text or viewer names are stored.

## Rebuild

The package is built with Vite. Scripts are bundled and minified, with no source maps. No code is generated at runtime and nothing is fetched as code: the build fails if a source map or a loosened content security policy ends up in the output.

Requirements: Node.js 22.12 or newer (22.x LTS) and npm. Any OS works.

```sh
npm ci
npm run build
```

`npm ci` installs the exact versions in `package-lock.json`. `npm run build` writes:

- `dist/firefox`: the Firefox package (its files are the contents of the uploaded zip)
- `dist/chrome`: the Chrome package

`npm run package` does the same from clean and writes the upload zips and the source zip to `dist/`. `THIRD_PARTY_LICENCES.txt` in each package is generated from the bundled dependencies.

The build is deterministic: building the same commit twice gives byte-identical files. To compare with the upload:

```sh
cd dist/firefox && find . -type f | sort | xargs sha256sum
```

Entry points (all in `src/`):

| File in the package | Source |
|---|---|
| `content.js` | `src/content/index.ts` (draws emotes and badges in Twitch and Kick chat) |
| `main.js` | `src/main/` (runs in the page's own world; reads sender, channel and signed-in viewer IDs that the sites keep only in their page data. On Twitch it asks Twitch, through the page's own GraphQL client, for user card facts, a moderator's message history and the emote sets you can use; on Kick it asks kick.com for your signed-in name. It reads and sends no tokens, and sends nothing to anyone but the site itself) |
| `appearance.js` | `src/content/appearance.ts` (corner and accent style on other twitch.tv pages and frames) |
| `dashboard.js` | `src/content/dashboard.ts` (cyex.tv channel dashboard) |
| `permission.js` | `src/menu/permission.ts` (the "Allow access" button in a small extension frame) |
| `theme.js` | `src/theme/index.ts` (sets the theme before an extension page paints) |
| `background.js` | `src/background/` (fetches emote and badge lists from the providers) |
| `menu.js`, `options.js`, `popup.js`, `onboarding.js` | `src/menu`, `src/options`, `src/popup`, `src/onboarding` |
| `manifest.json` | `scripts/manifest.mjs` |
| `icons/` | `scripts/icons.mjs` |

## Network

Always, to show emotes and badges:

- api.cyex.tv
- 7tv.io
- api.betterttv.net
- api.frankerfacez.com
- api.cyex.app/badges/v1

These requests carry the open channel's ID and, for cyex.tv, 7TV and card lookups, user IDs or logins; cyex deck, BTTV and FFZ badge lists are downloaded whole. This is why the Firefox manifest declares `browsingActivity` as required. No cookies or sign-in (the only sign-in is the optional one for "Sync favorites"). Live updates use wss://api.cyex.tv/v1/events and wss://events.7tv.io/v3. Pictures load from cdn.cyex.tv, cdn.7tv.app (or cdn.lilb.dev), cdn.betterttv.net, cdn.frankerfacez.com, static-cdn.jtvnw.net and files.kick.com. A name font (a WOFF2 file, no code) loads once per page from cdn.cyex.tv/cosmetics/fonts/ when a chatter on screen uses it; the “Name fonts” switch turns that off. Optional badge sets load their pictures from the addresses in their lists. On an offline Twitch channel, one more request to api.cyex.tv asks for that channel’s offline screen (Offline screens, on by default), and its picture or video loads from media.cyex.tv as an ordinary image or video element, which needs no host permission. “Help count channel emotes” is off by default. It checks in with the platform and channel ID. One selected device reports cyexTV emote IDs and aggregate counts to api.cyex.tv/v1/usage/report without chat text or viewer names. Firefox also requests websiteContent for this option.

Optional: each host below is asked for only when the user switches its feature on in the settings, and given back when they switch it off.

| Feature | Host | What is sent |
|---|---|---|
| Recent chat and usercards | recent-messages.zneix.eu | channel name, with browser access |
| Optional archived messages and earlier names | logs.cyex.app | channel name and, for individual lookups, a username or user ID |
| Link previews | embed.cyex.app, braize.pajlada.com | the link being hovered |
| Translate | translate.googleapis.com | the one message the button was pressed on |
| User card lookups | api.ivr.fi, roles.tv | the login or ID of the person whose card is open |
| Extra badge sets | api.ffzap.com, raw.githubusercontent.com, flxrs.com, chatterinohomies.com, itzalex.github.io | nothing; public lists are downloaded |
| Desktop notifications | (the `notifications` permission) | nothing |

Link previews, Translate, the user card lookups, the emote counts and 7TV presence send something from the page to another service. On Firefox, switching one of them on also asks for the optional `websiteContent` data consent, from the same click (`src/permissions.ts`). It's given back when the last of them is switched off.

## Trying it

1. Install the package and open any busy Twitch channel that uses 7TV or BTTV emotes, e.g. a large English-language stream.
2. Words in chat turn into emote pictures, and hovering one shows where it comes from.
3. The toolbar button opens the popup. The cyex.tv mark in the site's top bar ("cyex.tv settings") opens the settings, where every provider and every optional feature has its own switch.

Kick works the same way on kick.com.

## Licence

AGPL-3.0, source at https://github.com/cyex-tv/extension. `LICENSE` ships in the package. `npm run licences` checks that every dependency's licence is compatible.
