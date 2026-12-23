# Releasing

From `main` to the Chrome Web Store and Firefox Add-ons. Scripts and the workflow build; only the owner uploads. Nothing here publishes by itself.

Firefox Add-ons already lists `extension@cyex.tv` 0.1.2 publicly. Its description says things that are not true for 0.1.3 (among them the recent history claim), so replace the description and the privacy policy with the texts below when 0.1.3 goes up.

## 1. Before the tag (owner)

- [ ] The privacy page at https://cyex.tv/privacy covers every service the extension can contact and has the Limited Use sentence. It lives in the platform repo; deploy it first.
- [ ] `package.json` has the version to release, and `src/menu/changelog.ts` has its entry. Both stores refuse a version they already have.
- [ ] `docs/test-checklist.md` passes in Chrome and Firefox.
- [ ] CI on `main` is green.

## 2. Build (script)

```sh
git tag v0.1.3 && git push origin v0.1.3
```

The "Release packages" workflow checks that the tag matches `package.json`, runs the licence check, type check and tests, and runs `npm run package`. Download its artifact. It holds:

- `cyex-tv-0.1.3-chrome.zip`
- `cyex-tv-0.1.3-firefox.zip`
- `cyex-tv-0.1.3-source.zip` (the source of the tagged commit)

The same files come from `npm run package` on a clean checkout of the tag (in `dist/`). The workflow can also be started by hand; it then skips the tag check.

## 3. Screenshots (owner)

Five at 1280×800, dark and light, made-up names where people show, plus a 440×280 promo tile for Chrome. The 128 px icon is in the package.

## 4. Chrome Web Store (owner)

Needs a developer account with the fee paid and two-step verification. Check first whether a cyex.tv item already exists; if it does, upload to it.

1. Developer dashboard → Items → New item (or the existing item → Package → Upload new package). Upload `cyex-tv-0.1.3-chrome.zip`.
2. Store listing: name, summary, description and category from `docs/store-listing.md`. Add the screenshots and the promo tile. Homepage https://cyex.tv, support https://github.com/cyex-tv/extension/issues.
3. Privacy practices: paste the texts below.
4. Distribution: public, all regions.
5. Submit for review.

The update adds all of twitch.tv and cyex.tv to the sites the extension runs on. Chrome switches an installed extension off until its user accepts new sites, so say so in the release note if anyone already has it.

### Single purpose

> Customize how you read and take part in Twitch and Kick chat: emotes, badges, name paints, filters, message tools and chat controls.

### Permission justifications

storage

> Keeps the user's settings, filters, notes and local emote counts in the browser.

activeTab

> Lets the toolbar popup see which channel the current tab shows, after the user clicks the button, so the extension can be switched off for that channel.

notifications (optional)

> Desktop notifications for mentions, followed channels going live and new bell items. Asked for only when the user switches one of them on.

Host permissions

> api.cyex.tv, 7tv.io, api.betterttv.net, api.frankerfacez.com and api.cyex.app/badges/v1 serve the emote, badge and name paint lists. Content scripts on www.twitch.tv and kick.com draw them in chat and add the chat tools. The script on other twitch.tv pages only applies the chosen corner and accent style. The script on cyex.tv lets the user's channel dashboard read the emote totals kept in this browser. Every other host is optional and asked for only when the user switches its feature on: recent-messages.zneix.eu (recent chat), logs.cyex.app (older messages), embed.cyex.app and braize.pajlada.com (link previews), translate.googleapis.com (translate one message), api.ivr.fi and roles.tv (user card facts), and api.ffzap.com, raw.githubusercontent.com, flxrs.com, chatterinohomies.com, itzalex.github.io and satorino.satos.cc (extra badge lists).

Remote code

> No, I am not using remote code. All code is in the package.

### Data usage

Tick:

- Personally identifiable information: user IDs and usernames of the signed-in user and of people in chat are sent to the services above to load badges, paints and facts.
- Personal communications: one chat message is sent to Google Translate when the user presses Translate on it.
- Web history: the channel that is open is sent to the emote providers.
- User activity: optional emote use counts and optional 7TV presence.
- Website content: a hovered link is sent to the link preview source the user picked.

Leave unticked: health, financial and payment, authentication, location.

Tick all three certifications (no sale of data, no use unrelated to the single purpose, no use for creditworthiness or lending).

Privacy policy URL: `https://cyex.tv/privacy`

The policy needs this sentence:

> The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 5. Firefox Add-ons (owner)

1. Developer Hub → cyex.tv → Upload New Version. Upload `cyex-tv-0.1.3-firefox.zip`.
2. Platforms: desktop only. Leave Android unticked (not tested).
3. "Do you need to submit source code?": yes. Upload `cyex-tv-0.1.3-source.zip`.
4. Release notes: the 0.1.3 lines from `src/menu/changelog.ts`.
5. Notes to reviewer: the text below.
6. Product page: replace the summary and description with `docs/store-listing.md`, replace the privacy policy with a link to https://cyex.tv/privacy, set homepage https://cyex.tv and support https://github.com/cyex-tv/extension/issues, licence AGPL-3.0.

### Notes to reviewer

> Source and build: unpack the source zip, then with Node.js 22.12 or newer run `npm ci` and `npm run build`. The add-on's files are in `dist/firefox` and are byte-identical to the upload. Scripts are bundled and minified with Vite; there are no source maps, no generated code at run time and no remote code.
>
> Trying it needs no account: open a busy Twitch channel that uses 7TV or BetterTTV emotes. Emote words in chat become pictures. The toolbar button opens a popup, and the cyex.tv mark in the site's top bar opens the settings. kick.com works the same way.
>
> Data: `browsingActivity` is required because loading a channel's emotes tells the providers which channel is open. `websiteContent` is optional and asked for with the features that send something from the page: link previews, Translate, user card lookups, emote counts and 7TV presence. All other hosts are optional and asked for on their own switch. Network behaviour, host by host, is in `docs/store-review.md` in the source.

## 6. After approval

- [ ] Install from each store into a fresh profile and open a Twitch and a Kick chat.
- [ ] Put the listing addresses into `apps/web/src/lib/home/stores.ts` in the platform repo (Brave uses the Chrome one) and check `/download`.
