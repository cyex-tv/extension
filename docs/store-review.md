# Notes for store reviewers

How to rebuild the uploaded package from source, and what the extension does with the network. The listing text is in `docs/store-listing.md`.

## Twitch appearance

The isolated appearance script matches HTTPS pages and frames under twitch.tv, including the Creator Dashboard. It reads the saved corner and accent preferences and attaches or removes a local stylesheet. It does not inspect page content or contact any service. On the main www.twitch.tv page the existing content script handles appearance alongside channel opt-outs. Chat scripts and the page bridge remain limited to top-level www.twitch.tv and kick.com.

## Usercards

On Twitch, the picture switch uses the existing cyex.tv avatar lookup by Twitch ID and the 7TV cosmetics bridge by login. Only the matching Twitch account's artwork is used. The native Twitch image remains in place when custom pictures fail. Users can disable profile pictures, badges, paints and the 7TV profile link in Users → Usercard. Cross-channel roles and account details still require their optional permissions.

## Additional providers

The Satorino switch requests access to satorino.satos.cc for its public badge feed. The optional 7TV image mirror serves artwork from cdn.lilb.dev. Presence is off by default. Enabling it resolves the signed-in Twitch ID through 7tv.io, sends the corresponding 7TV account ID and channel ID, and scopes private presence to the EventAPI session. After a local chat message, public presence can show the viewer’s cosmetics to other people in chat. No message text is sent by this feature.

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

The build is deterministic: building the same commit twice gives byte-identical files. To compare with the upload:

```sh
cd dist/firefox && find . -type f | sort | xargs sha256sum
```

Entry points (all in `src/`):

| File in the package | Source |
|---|---|
| `content.js` | `src/content/index.ts` (draws emotes and badges in Twitch and Kick chat) |
| `main.js` | `src/main/` (runs in the page's own world; reads sender and channel IDs that the sites keep only in their page data, and sends nothing anywhere) |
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

These requests carry the open channel's ID and the IDs of people chatting, so the right emotes and badges load. This is why the Firefox manifest declares `browsingActivity` as required. No cookies or sign-in. On an offline Twitch channel, one more request to api.cyex.tv asks for that channel’s offline screen (Offline screens, on by default), and its picture or video loads from media.cyex.tv as an ordinary image or video element, which needs no host permission. “Help count channel emotes” is off by default. It checks in with the platform and channel ID. One selected device reports cyexTV emote IDs and aggregate counts to api.cyex.tv/v1/usage/report without chat text or viewer names. Firefox also requests websiteContent for this option.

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

Link previews, Translate and the user card lookups send what's on the page to another service. On Firefox, switching one of them on also asks for the optional `websiteContent` data consent, from the same click (`src/permissions.ts`). It's given back when the last of them is switched off.

## Trying it

1. Install the package and open any busy Twitch channel that uses 7TV or BTTV emotes, e.g. a large English-language stream.
2. Words in chat turn into emote pictures, and hovering one shows where it comes from.
3. The toolbar button opens the popup. The cyex.tv mark in the site's top bar ("cyex.tv settings") opens the settings, where every provider and every optional feature has its own switch.

Kick works the same way on kick.com.

## Licence

AGPL-3.0, source at https://github.com/cyex-tv/extension. `LICENSE` ships in the package. `npm run licences` checks that every dependency's licence is compatible.
