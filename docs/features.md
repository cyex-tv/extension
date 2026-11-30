# Chat features

What the extension does besides emotes, badges and paints, and why. The list was made from the public feature lists, settings pages and changelogs of 7TV, FrankerFaceZ and BetterTTV, and from cyex deck's settings and chat (the desktop client, whose wording, defaults and colours the extension follows). No 7TV or BTTV code is used; their licences don't allow it. FFZ is Apache-2.0, but nothing here is taken from it either.

Columns: **Who has it** (7 = 7TV, F = FFZ, B = BTTV, D = cyex deck). **Twitch / Kick**: feasible in a content script on that site (yes, partly, no). **Effort** and **value**: S, M, L. **Decision**: built (with the PR group) or later, with the reason.

Every feature has its own switch on the settings page (Chat, Emotes and badges, Highlights, Ignores, Usercard, Hide on Twitch, Hide on Kick, Channels), with defaults from cyex deck, except that sounds start off and anything the site already does itself starts off. A feature that 7TV, BTTV or FFZ also has is left to that extension when it is installed (no doubled emote menus or Tab handlers), unless "Draw anyway" is on.
The settings page keeps all of this calm: three sidebar groups like cyex deck's (Chat, Page, Extension), a search across every page, one-line hints, "Reset" per section with undo, a keyboard shortcut list, and a backup file (export, import, reset everything) under About.

On a fresh install a short welcome page opens (three steps: which emote providers, a starting look with a "Clean Twitch" preset, where settings are), with "Skip, use defaults" on every step. Completion is stored in storage.local; it can be reopened from Settings → About. The extension's own pages follow a Theme setting (like the system by default, or dark or light).
Chat cosmetics from cyex.tv (badges before the name, name paints on it) come from `api.cyex.tv/v1/cosmetics` and follow changes live over the events socket. They have their own "cyex.tv" switch (on by default), work on Twitch and Kick, respect "Animations" (first frame when off) and "Readable colours", and win over a 7TV paint on the same name.

## Limits and safety

Synced storage keeps 8 KB per item, so a change that would not fit is refused with "Too big to sync: N KB of 8 KB. Remove some rules or names." and the page and the stored copy stay as they were (the popup, the settings page, an import and the welcome page all do this); lists are capped (40 rules, 100 names, 200 channels switched off). Regex rules run on RE2 (see below), so no pattern can freeze a tab; a pattern RE2 can't run (backreferences, lookarounds, counts past 1000, or one too large) is turned down with the reason under its row, rules like that in stored settings are ignored ("Not used: ..."), rules imported from a file arrive with Regex switched off (with a notice), and a regex only sees the first 200 characters of a line. The backup file also holds the hidden emotes; importing asks for a second click first and saves the settings before the notes and hidden emotes, so a failed import changes nothing. Direction overrides and isolates (U+202A-202E, U+2066-2069) are stripped from messages, names and nicknames, and names are drawn as their own bidi island.

Chat never waits for the emote providers: the background gives a provider 5 seconds (answer and body) and then answers with an error, and the content script starts hidden people, ignores, highlights and the rest at once, drawing emotes and badges on the lines on screen as each provider answers. A channel switch doesn't wait for the new channel's sets either. Messages waiting to be handled are capped at 500 (dropped first: ones the site already removed, then the oldest) and are handled on a timer when the tab is hidden, where frames don't run; the chatters remembered for personal-emote and cyex.tv look lookups are capped at 5000. The popup and the settings page follow each other's changes and save only what they changed themselves, onto the settings read fresh from storage, so neither undoes the other (the welcome page too: it writes only what its choices changed); changes within 150 ms are saved as one write (the last value wins) and a page that is closing writes what is waiting at once, a refused write puts the page back on what is stored, and the browser's write limit reads "Saving too fast, try again in a moment." A section's Reset undo puts back that section only. Hidden emotes keep a picture only from the providers' CDNs (cdn.7tv.app, cdn.betterttv.net, cdn.frankerfacez.com, cdn.cyex.tv), so a hand-made backup can't make the settings page load an image from anywhere else, and channel IDs from the page are used only when they are digits.

### Regex engine (decision, 2026/11/18)

Highlight and ignore rules with Regex on are matched with [re2js](https://github.com/le0pard/re2js) 2.9.1, a pure-JavaScript port of RE2, instead of the browser's own regex engine. RE2 never backtracks: matching takes time in proportion to the line, whatever the pattern, so `.*.*.*.*Z`, `\s*\s*\s*$` or `^(?:a?){200}$` cost the same as a plain word (the re-attack measured 15 s for the first one on a 200-character line with the browser's engine; every pattern from that sweep now runs in well under 50 ms, `tests/reattack-fixes.test.ts`). Three earlier attempts to spot slow patterns by their shape kept leaking, so the shape check is gone.

- Licence: MIT (copyright Oleksii Vasyliev), on ADR 0007's allow-list and fine with AGPL-3.0; it isn't 7TV, BTTV or FFZ code. `npm run licences` checks it.
- Size: see Build below (the build is minified); no network, no files of its own.
- Browsers: plain ES2020 classes, no `eval`, `new Function` or WebAssembly, so it needs nothing in the MV3 content security policy and runs the same in Chrome, Edge and Firefox.
- What changes for people: RE2 syntax. No backreferences (`\1`) or lookarounds (`(?=`, `(?!`, `(?<=`, `(?<!`), `[^]` isn't valid, and counted repeats stop at 1000 (nested ones multiply). RE2's cost per character grows with the compiled pattern, so a pattern over 1000 steps (big counted repeats such as `(?:a?){999}(?:b?){999}`) is turned down as too large; under that a 200-character line takes a few milliseconds even on a slow machine. The settings page says which of these a pattern uses, under its row. `\b`, `\d` and `\w` are ASCII as in RE2; `\p{L}` works for any script.
- Plain-word rules (Regex off) still use the browser's engine: they are escaped literals, which can't backtrack badly.

Rejected: a stricter shape check with a per-rule time breaker (switch a rule off after one slow match). It still lets one slow match through per rule and tab, and the checks were proven leaky three times.

## Features behind a permission (decision, 2026/11/30)

Four features need more than the install asks for. None of it is in the install prompt: each is off by default, and switching it on (or picking another source) on the settings page asks the browser for exactly what that choice needs, straight from the click (`requestFor(key, next)` in `src/permissions.ts`; the switch is saved only when the browser says yes). What nothing switched on needs any more can be given back (`releaseUnused`). The background checks the permission again before every request, so one taken back in the browser's settings just stops the feature. The sources are cyex deck's, with its defaults: users who'd rather stay out of the cyex services pick the alternative deck offers.

- **Recent history** (Twitch only; Kick has no such service). When a chat opens, the last messages (100 by default, up to 800) come from recent-messages.zneix.eu, the service cyex deck uses; "Fill gaps from logs.cyex.app" (on, as in deck) asks logs.cyex.app for the last day when the service has nothing for the channel. Lines are read from IRC (tags, emote positions counted in code points, badges, /me, replies, sub notices, and deletions from the service's `rm-deleted` tag or a later CLEARMSG / CLEARCHAT) and drawn Twitch-shaped, so our emotes, badges and paints land on them like on any line, faded, with a head saying where they came from and a "Live chat" rule under them. They carry `data-cyextv-history` and count as arrived at 0, like the backlog at load: highlighted, but no chime, no mentions list, no notification, no repeat counting. Placement trade-off: Twitch's list belongs to its React code, which adds and trims its own lines, so lines slipped in among them would be thrown out; the history is our own block just above Twitch's list, in the same scroll area. It scrolls with chat, but isn't interleaved with anything Twitch shows itself and isn't trimmed by Twitch (it is capped instead). Deleted messages follow the "Deleted messages" setting (strike, faded, hidden). Twitch's own badges aren't drawn on history lines (their pictures need Twitch's API); our providers' badges are.
- **Link previews**. Hold the pointer on a link in chat (or Tab to it) and a card shows the host the link really goes to, first and largest (in its xn-- form for look-alike names, "Shortened link via bit.ly" or "Written as ..." when the link went somewhere else), then the title, a few lines and the picture (small, medium or large). The extension never opens the link itself: like cyex deck, "Link previews from" picks a resolver. cyex (default) asks cyex's own resolver (embed.cyex.app) for links on deck's trusted list (YouTube, Twitch, Kick, Reddit, X, imgur, Spotify and the like) and Chatterino's public resolver (braize.pajlada.com) for every other link, and for a trusted one cyex has no card for; Chatterino asks Chatterino's alone. Only those hosts are asked for. A link is never sent if it isn't plain http(s) on the public web (javascript:, data:, file:, sign-in parts, odd ports, localhost, private and link-local addresses, IPv6 literals are refused). The background gives a preview 4 seconds, sends no cookies or referrer, reads 256 KB of an answer and 1 MB of a picture at most, and keeps answers in memory for 10 minutes. Pictures come only through the resolver's own picture proxy and reach the page as a data: URL; Chatterino's tooltip HTML is cut into plain text lines in one pass (bold kept), cyex's card is JSON; everything is drawn with textContent in our own shadow root. Escape closes the card. Streamer mode will switch it off (a TODO hook is in place).
- **Desktop notifications** (the optional `notifications` permission). "When you're mentioned": a live message that mentions you (Twitch or Kick, needs mention highlights on), not your own, by default only while the chat isn't in view, at most one every 10 seconds per chat; clicking it goes to that tab. "When a followed channel goes live" (off): Twitch's side bar lists your followed channels that are live, for you, in the page, so no token of ours is needed; every 30 seconds the list is read and a channel not on it in the last 10 minutes is news (the first look only learns). It needs a Twitch tab open and you signed in, and reads the side bar's markup (selectors in `src/sites/twitch.ts`, to check live now and then); a collapsed side bar may not show the categories. The same alert from several tabs shows once (30 minutes per channel or mention). Clicking opens the channel. Replies count when they contain your @name (Twitch puts it there); a reply detector of its own is later.
- **Translate button** (`translate.googleapis.com`). A small button at the end of each chat line (shown on hover or focus, reachable with Tab; the row is shared, so later line actions add their own button) sends that one message's words, without our emotes, to Google Translate's free endpoint (as cyex deck does; deck's Microsoft fallback isn't built) and shows the translation under the line as text, with the language it came from. Into the browser's language, or one picked in the settings. Nothing is sent until you press it.

## Selector check

The popup's "Check this page's selectors" (on any Twitch or Kick page) and the keyboard command Alt+Shift+H (changeable under the browser's extension shortcuts) open a small panel on the page, in its own shadow root, so it is nothing of the site's UI and the site's styles can't reach it. It lists every chat hook (chat list, messages, message text, name, timestamp slot, badge slot, message box, button slot, deleted notice, claim button, user card) and every "Hide on ..." part with "found" or "not found on this page" and how many elements matched (for hide parts also which of the selectors did), a "Not found" filter, Refresh, and "Copy report" (JSON: the extension version, site, kind of page, day, and per key found / count / selectors; no names, messages or addresses). Parts that only exist at times (a hype train, a deleted message, the claim button) show as not found until they appear. The tests run the same check against the fixtures in `tests/site-fixtures.ts`, so a selector edit that stops matching its fixture fails. It needs no permission (`commands` and `tabs.sendMessage` are free).

## Messages and reading

| Feature | Who has it | Twitch | Kick | Effort | Value | Decision |
|---|---|---|---|---|---|---|
| Deleted and timed-out messages kept: strike, faded or hidden | 7 F B D | yes | partly | M | L | built (chat looks) |
| Timestamps, 24h or 12h, seconds optional | 7 F B D | yes | yes | S | M | built (chat looks), off: both sites have their own |
| Readable name colours (WCAG 4.5:1 against the chat background) | 7 F B D | yes | yes | S | L | built (chat looks) |
| Alternate line backgrounds ("split chat") | F B D | yes | yes | S | M | built (chat looks) |
| Lines between messages | F D | yes | yes | S | S | built (chat looks) |
| Chat text size | F D | yes | yes | S | M | built (chat looks) |
| Last-read line when you switch away | D | yes | yes | S | M | built (chat looks) |
| Chat font (system, serif, mono), line height, compact lines | F D | yes | yes | S | M | built (more features); fonts are a short system list, since a page can't list the user's fonts |
| Invisible characters removed (zero-width spaces, word joiners, 7TV's U+E0000 duplicate bypass) | 7 | yes | yes | S | M | built (more features), on: emotes at the end of a message match again. ZWNJ, direction marks and ZWJ inside emoji stay |
| Stacked accents ("zalgo") cut to three marks per letter | - | yes | yes | S | S | built (more features), on |
| Chat search, rate meter, screen reader announcements | D | partly | partly | M | S | later: the sites' lists are virtualised, so a search only sees what's drawn |
| Pause chat on hover or while holding a key | 7 F B D | no | no | L | M | later: Twitch has it natively (Chat settings → Pause chat), and stopping the sites' own auto-scroll needs their React internals |
| Smooth new messages, hold chat back to match stream delay | D | no | no | L | S | later: the sites own the list rendering |
| Recent history when opening a chat | 7 F B D | yes | no | L | M | built (permission features): recent-messages.zneix.eu, gaps from logs.cyex.app, own block above Twitch's list; see above |
| Show joins and parts | D | no | no | L | S | later: needs an IRC connection of our own |

## Highlights and ignores

| Feature | Who has it | Twitch | Kick | Effort | Value | Decision |
|---|---|---|---|---|---|---|
| Mentions of your name highlighted | 7 F B D | yes | yes (add your name) | S | L | built (highlights) |
| Sound on mention, off by default | 7 F B D | yes | yes | S | M | built (highlights) |
| Sound choice (chime, ping, pop) and volume | 7 D | yes | yes | S | S | built (more features); made with WebAudio, no files and no file picker (an extension page can't play local paths) |
| Mentions list in the toolbar popup | D | yes | yes | S | M | built (more features): the latest 50 live mentions with channel, sender and time, on this device only (storage.local), with Clear |
| Custom words: whole word, match case, regex, colour, sound, colour only the words | 7 F B D | yes | yes | M | L | built (highlights) |
| People highlighted by login | 7 F B D | yes | yes | S | M | built (highlights) |
| First messages marked (green) | 7 F D | yes | no (no flag in Kick's data) | S | M | built (highlights), Twitch |
| Your own messages highlighted | F D | yes | yes | S | S | built (highlights) |
| Never highlight (bots) | F D | yes | yes | S | M | built (highlights) |
| Ignore words: hide the message or swap the words | 7 F B D | yes | yes | M | L | built (highlights) |
| Hide people locally | 7 F B D | yes | yes | S | L | built (highlights) |
| Hide the messages of people you blocked on the site, from the site's own blocked list | - | no | no | M | S | not built: neither site puts the blocked list in the page. Twitch keeps it behind its signed-in GraphQL API (needs the account's auth token, which an extension must not lift out of the page), Kick behind its session API; both would also be undocumented endpoints we can't check from here. "Hide people locally" (Ignores) does the job with a list of your own, and a block on the site hides the person's messages there already where the site supports it. To revisit if either site publishes a blocked-users call that works with the page's own session, or the browser's own cookies without new permissions |
| Badge rules, "sent from" rules, look-alike letters | F D | partly | no | M | S | later: badge names need Twitch's badge data per message |
| Desktop notifications on mention, followed channel live | 7 D | yes | partly (mentions) | M | M | built (permission features): optional `notifications` permission; live alerts read Twitch's side bar, no token |
| Mentions tab / custom feeds, taskbar flash | D | no | no | L | S | later: an extension has no second chat pane |
| Translate a message | 7 D | yes | yes | S | M | built (permission features): a button at the line's end, Google Translate |

## Writing

| Feature | Who has it | Twitch | Kick | Effort | Value | Decision |
|---|---|---|---|---|---|---|
| Tab completion of emotes from every provider | 7 F B D | yes | yes | M | L | built (composer) |
| Tab completion of chatters after @, comma option | 7 F B D | yes | yes | M | L | built (composer) |
| Emote menu: tabs per provider, search, favourites, most used | 7 F B D | yes | yes | L | L | built (composer) |
| Emote suggestions after a colon | 7 D | partly | partly | M | M | later: the sites' editors draw their own suggestion lists; Tab covers it |
| Quick replies, custom commands, spell check, send button | D | partly | partly | M | S | later: browsers do spell check; the rest are deck-sized features |
| Message history with up/down | F B | partly | partly | M | S | later: Twitch has it natively |

## People

| Feature | Who has it | Twitch | Kick | Effort | Value | Decision |
|---|---|---|---|---|---|---|
| Usercard: their messages in this chat since you opened it | 7 F D | yes | partly | M | M | built (usercard), on the site's own card |
| Usercard: account age, follow age | 7 F D | native | native | - | - | the sites' cards show these already |
| Usercard: earlier names | D | no | no | M | S | later: needs logs.cyex.app and a host permission (asked in questions) |
| Nicknames (shown instead of the display name) and notes, local | D | yes | yes | M | M | built (more features): edited on the site's card and on the settings page, kept in storage.local per platform (`twitch:login`, `kick:login`; older entries by login alone became Twitch ones once, and version 1 backups read the same way); the name's own text node is never touched (CSS draws the nickname), the real name and the note are in the tooltip on Twitch |
| Name click actions (mention, copy, logs) per modifier | D | partly | partly | M | S | later: clashes with the sites' own card on click |
| Mod tools (ban/timeout buttons, mod cards) | 7 F B D | partly | partly | L | M | later: needs care with the sites' mod APIs; separate group |

## Page and clean up

| Feature | Who has it | Twitch | Kick | Effort | Value | Decision |
|---|---|---|---|---|---|---|
| Hide bits, channel points, predictions, Hype Chat, leaderboard, recommended channels, viewer count | 7 F B | yes | partly | S | M | built (clean up), Twitch |
| Hide on Twitch: side bar (whole, followed, recommended, viewers also watch, stories), top bar (Prime, Get Bits, Ad-Free/Turbo, whisper windows), under the stream (viewer count, sub/gift buttons, bell, unfollow, about and panels), over chat (community highlights, Hype Train, predictions and polls, pinned Hype Chats, leaderboard, gift banners, chat header), in chat (welcome message, sub/gift notices, cheer pictures, reply button, first-time chatter prompt), by the message box (bits, Hype Chat, points), player (extensions, celebrations, title bar, clip button) | 7 F B | yes | - | M | L | built (hide UI): 33 switches, all off by default. One stylesheet, one rule per selector scoped to a class on `<html>`; switching flips a class. Selectors per key in src/sites/twitch.ts, most stable first |
| Hide on Kick: side bar (whole, following, recommended), pinned message, predictions and polls, gift banners, gift leaderboard, Kick's emote button, Kicks button | - | - | yes | S | M | built (hide UI); 7TV has no Kick hide settings. Kick's markup has few hooks, so these need live checks |
| Hide chat rules popups (Twitch, Kick) | - | no | no | S | S | not built: both sites make you accept the rules before you can send; hiding the card would leave the message box locked |
| Hide mod buttons for non-mods | - | - | - | - | - | not needed: the sites only draw them for mods |
| Hide the whole chat input, send button, player controls | 7 | yes | yes | S | S | not built: hides things people need; the sites' own "hide chat" covers the rest |
| Claim bonus channel points | 7 F B | yes | no | S | M | built (clean up), off by default |
| Large emote previews in the tooltip | 7 F B D | yes | yes | S | M | built (clean up group) |
| Clicking an emote adds it to your message, or copies its name | 7 F B | yes | yes | S | M | built (more features): adds it by default; Ctrl/Cmd/Alt clicks stay the browser's |
| Animate only when the window is focused | - | yes | yes | S | M | built (focus animation), setting "Animate only when focused" under Emotes and badges, off by default, only with Animations on: when the window loses focus or its tab is hidden, animated emotes and badges swap to their first frame and cyex.tv image paints to their still, and back when it returns (a swap of `src`, nothing redrawn; emotes drawn while away start frozen). 7TV's paints have no still, so they keep moving, as under "Animations off" |
| Emote size | D | yes | yes | S | S | built (more features), 50 to 300 % of 28 px |
| Link preview cards (Twitch's clip and video cards) hidden | 7 | yes | - | S | S | built (more features), in Hide on Twitch |
| Emote usage stats page | 7 D | yes | yes | S | S | later: the emote menu's "most used" row already shows them |
| Repeat counting and near-duplicate handling | 7 D | yes | yes | M | S | built (repeats): chat looks, setting "Repeated messages": off (default), count or count and dim. The same message from different chatters within 20 seconds (a repeat keeps the group alive) folds into the first with a "×N" counter; "count" hides the repeats, "count and dim" keeps them faded. Same after lower-casing, collapsing spaces, dropping invisible characters, stacked accents and punctuation around words (NFKC, so full-width letters match); a message of only emotes (or one word said several times) counts by which words it uses, not how many. Never folded: your own messages (and your other names), highlighted messages (mentions, people, words, first messages), deleted ones, the backlog at load, one chatter repeating themselves. When the first message is deleted its repeats show again; a repeat that comes after the first was deleted starts a new group. Only CSS, attributes and our own counter node: the site's nodes stay |
| Keyboard shortcuts (emote menu) | F D | yes | yes | S | S | built (usercard group) |
| Link previews | 7 F D | yes | yes | L | M | built (permission features): through cyex's or Chatterino's link resolver, like cyex deck; no broad host permission |
| Theatre mode tweaks, player tweaks | F B | partly | no | L | S | later: out of chat scope |
| Emote effects (w!, h!, ffzX) | F B D | yes | yes | M | S | later: zero-width overlays already show; flips and widening next |
| Unlisted 7TV emotes blurred | D | yes | yes | S | S | later: needs 7TV's listed flag in the provider data |
| Hidden emotes (right-click to hide) | D | yes | yes | M | S | built (hide emote): right-click one of our emotes in a chat line, "Hide this emote" (a small menu in its own shadow root; Shift or Ctrl with the right button keeps the browser's menu, as does an emote outside chat lines). The list is on this device (storage.local, 200 at most, kept by provider and ID, not name), managed under Emotes and badges → Hidden emotes with Unhide, Unhide all and undo, and changes at once in every open chat. A hidden emote shows as its name or as nothing (setting); the switch "Hide emotes with a right-click" is on by default, and off shows every emote again while keeping the list. A hidden emote shown as its name offers "Show this emote" on right-click. Applied with CSS rules keyed by provider and ID, so nothing is rewritten. Not in the settings backup file (device-only, like the emote menu's favourites) |

## Theme default (decision, 2026/11/19)

The Theme setting starts as "like the system": a first-run user on a light OS gets the light popup, settings and welcome page, and a dark OS gets dark. Settings are stored as a diff against the defaults, so a user who picked Dark before this change has nothing stored for the theme and cannot be told from one who never touched it. Nothing is migrated: those users follow the system until they pick Dark again, which is now stored (`{ theme: 'dark' }`) and kept. Users who chose Light or Like the system keep that.

## Build and store review (decision, 2026/11/19)

`npm run build` writes `dist/chrome` and `dist/firefox` with minified JS (esbuild, through Vite) and minified CSS. No source maps are written, so none is in the packaged zip. The readable source is this repository.

To reproduce the exact build a store reviewer sees: Node 22.12 or newer, then `npm ci` and `npm run build` (one browser: `npm run build -- chrome` or `-- firefox`). Each entry is `src/<name>/index.ts` bundled into one script of the same name (the list is `ENTRIES` in `scripts/build.mjs`); the only third-party code bundled is `re2js` (MIT), pinned in `package-lock.json`. No `eval` or `new Function` appears in the output (the build fails if one does, or if a source map or a looser CSP shows up: `verify` in `scripts/build.mjs`), so the MV3 default content security policy holds.
