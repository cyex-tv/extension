# Chat features

What the extension does besides emotes, badges and paints, and why. The list was made from the public feature lists, settings pages and changelogs of 7TV, FrankerFaceZ and BetterTTV, and from cyex deck's settings and chat (the desktop client, whose wording, defaults and colours the extension follows). No 7TV or BTTV code is used; their licences don't allow it. FFZ is Apache-2.0, but nothing here is taken from it either.

Columns: **Who has it** (7 = 7TV, F = FFZ, B = BTTV, D = cyex deck). **Twitch / Kick**: feasible in a content script on that site (yes, partly, no). **Effort** and **value**: S, M, L. **Decision**: built (with the PR group) or later, with the reason.

Every feature has its own switch in the settings menu (Chat, Emotes and badges, Highlights, Filters, Users, Writing, Layout: Twitch and Kick, Channels), with defaults from cyex deck, except that sounds start off and anything the site already does itself starts off. A feature that 7TV, BTTV or FFZ also has is left to that extension when it is installed (no doubled emote menus or Tab handlers), unless "Draw anyway" is on.
The settings menu keeps all of this calm: a rail with Home, Changelog and three groups (Chat, Layout, Extension) of categories that open into sub-pages, a content column that scrolls through all of a category's sub-pages under sticky heads while the rail follows (scroll-spy), a search across every setting grouped by category (Ctrl or Cmd+K), one-line hints, "Reset" per section with undo, a keyboard shortcut list, and a backup file (export, import, reset everything) under Extension. The same menu opens from a cyex.tv button in the site's top bar (Twitch: between Get Bits and Get Ad-Free, or before the whispers, notifications and user menu when those are hidden or missing; Kick: before its notification and user controls), as a dialog in its own shadow root over the page, and full page as the browser's options page; the toolbar popup keeps its quick switches and opens it with Open settings. The dialog's code (menu.js) is loaded with import() on the first press of the button, so the content script's start doesn't grow; it is the one web-accessible file, for twitch.tv and kick.com only. Home has the version, links, quick switches (this channel, emote providers), what's new and Run setup again; Changelog lists every version (src/menu/changelog.ts).

On a fresh install a short welcome page opens: a card with a step strip on top. Welcome, then the roles that fit you (Viewer and chatter, Streamer, Moderator: any number, at least one to continue), then one short step per picked role with its 6 to 8 most important switches and choices, already set to that role's preset (src/onboarding/model.ts: viewer gets mention highlight and sound, Tab completion, timestamps, Clean Twitch and bonus points; streamer counted repeats, a hide set for what distracts while live, faded deletes, animate only when focused; moderator mod tools, slider, line buttons with the timeout lengths shown, keep messages on clear chat, every mod-only highlight, and /nuke shown but off). Picks combine: a switch is on when any picked role turns it on, and a choice comes from Moderator, then Streamer, then Viewer. A review lists only what will change, grouped by role, and any line can be removed (with undo); Finish saves those changes through the same diff saver as the other pages, and Done closes the tab. "Skip, use defaults" is on every step and saves nothing. There is no platform question: settings already apply per site. Completion is stored in storage.local and the page only opens on install; it can be reopened from Settings → Extension or Run setup on Home. The extension's own pages follow a Theme setting (like the system by default, or dark or light).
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
| Recent history when opening a chat | 7 F B D | partly | no | L | M | later: needs a history service and a host permission; Twitch shows some itself |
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
| Mentions tab / custom feeds, desktop pop-ups, taskbar flash | D | no | no | L | S | later: an extension has no second chat pane; notifications need another permission |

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
| Mod tools (line buttons, mod slider, user card mod bar, chat modes, /nuke) | 7 F B D | yes | partly | L | M | built (moderation), see Moderation below |

## Moderation

Mod tools follow cyex deck's: buttons at the start of each line, a mod slider, a mod bar on the site's user card, a chat mode menu, `/nuke`, and highlights only mods get. Settings live under `mod` (`src/settings.ts`); the settings page items are `MODERATION_SECTIONS` in `src/features/moderation/schema.ts`.

**How an action is sent.** Every action is the chat command you would type yourself (`/timeout nora 600 spam`, `/ban nora`, `/unban nora`, `/warn nora reason`, `/delete <message id>`, `/slow 30`, `/followers 10m`, `/subscribers`, `/emoteonly`, `/uniquechat`, `/clear` and their "off" forms). The extension types it into the site's own message box and presses Enter there (or clicks the site's send button when the box ignores the key), then puts back whatever you had started typing. There is no token and no API call: the site checks your rights as it does for anything you type. A command is only built from a plain login, a message id that is a UUID and a one-line reason of at most 200 characters (a reason can't start a second command), so nothing odd from a chat line ends up in the box. Commands go out one at a time, at least 350 ms apart and at most 40 in any 30 seconds (Twitch allows mods about 100), and the rest waits its turn.

**Who sees it.** Nothing shows until the page says you moderate the chat you are in. The page script reads Twitch's chat room (`isCurrentUserModerator`, and your login against the channel's for the broadcaster) and writes `data-cyextv-role` on the page; you also count as a mod once one of your own lines carries a moderator, lead moderator or broadcaster badge, and as the broadcaster when your login (or one of "Your other names") is the channel's. Anyone else sees no button, bar, menu or catcher, and a typed `/nuke` goes to the site untouched. The tools never act on the broadcaster, on anyone with a mod, lead mod, staff or admin badge, or on you: their lines get no buttons, their card no bar, and `/nuke` skips them.

**Line buttons.** Small icon buttons before the name (and our timestamp): delete, the first timeout length, ban by default; warn and unban can be added. Which ones and their order is the "Line buttons" list. Each has a tooltip with its label. Warn opens a small box for the reason, which Twitch requires. After a timeout or ban, a toast says so with Undo, and their lines get a short "(timed out 10m)" or "(banned)" note (setting "Note what you did", on).

**Mod slider** (on). Drag the handle at the start of a line to the right: the first 16 px do nothing, then the line fills in with what it will do, shortest timeout first, and the last tenth bans. Release sends it; Escape, or dragging back to the start, cancels. Focused with Tab, the arrow keys step through the same choices, Enter sends and Escape cancels.

**User card mod bar** (on). On the site's own card: one button per timeout length (60 s, 10 min, 1 h, 1 day by default; up to 8, edited as a list in seconds or like 10m), Ban, Unban (also ends a timeout), a reason box used by timeouts, bans and Warn, and "Delete last message" (the newest line from them seen here). It sits above our notes and the card's message list, which stays as it was. "Highlight their lines" (off) tints that person's lines while the card is open.

**Chat mode menu** (on). A shield button by the message box opens slow mode (3, 5, 10, 20, 30 s, 1, 2 min), followers-only (any follower, 10 min, 30 min, 1 h, 1 day, 1 week), subscribers-only, emote-only and unique chat, each with Off, and Clear chat, which needs a second click. The current mode isn't read from the page, so both On and Off are always offered.

**/nuke** (off; labelled as powerful). Typed in the message box: `/nuke <words or /regex/> [delete | timeout 10m | ban] [30s]`. Words match anywhere in a message in any case; a `/regex/` (with an optional `i`) runs on RE2 like regex highlight rules. Options count only after the action word, so a phrase may contain "ban". `30s` looks back 30 seconds over the messages seen here (at most 5 minutes; lines that were on the page when it loaded don't count); `30s+60s` also keeps acting on new matches for a minute after you confirm. The defaults (timeout, 60 s, look back 30 s, don't keep going) are settings. Nothing is sent before a confirm card says what will happen and to how many people (with their names); Cancel has focus, so a second Enter doesn't confirm. While it runs, a progress bar shows how many were sent, with Stop. `/nuke undo` lifts the timeouts or bans of the last nuke in this chat (deleted messages can't come back).

**Keep messages on clear chat** (on, for everyone). When a mod clears chat and every line goes at once, faded copies of what was on screen stay above the empty list under "Chat was cleared". Old lines the site prunes one by one, and a channel change, don't count. The copies are ours; the site's list is untouched. Deleted and timed-out lines themselves are covered by "Deleted messages" (Chat), which keeps their text with a "(deleted)" note.

**Mod-only highlights.** Lines from monitored or restricted suspicious users and raiders (on) and returning chatters (off) get a rail and tint in a colour per kind, and a small label. The page script looks for these on Twitch's message data under loose names (a "low trust" or "suspicious" treatment saying monitored or restricted, true flags named "returning" or "raid"), since Twitch doesn't document them: they need a check on the live site, and where Twitch doesn't put them in the page nothing shows.

**Kick.** The line buttons, slider, card bar, modes menu and /nuke work the same where Kick's markup and commands allow: timeout (sent in whole minutes, at least 1), ban, unban (also ends a timeout), slow, followers-only, subscribers-only, emote-only and clear (`/slow on 10`, `/followonly on 10`, `/subonly on`, `/emoteonly on`, `/clear`). Kick has no warn, no delete-by-id and no unique chat command, so those buttons and `/nuke ... delete` don't show or say so. You count as a mod on Kick only from your own line's badges (read from Kick's props) or when the channel is one of "Your other names" (Kick doesn't put the signed-in user in the page), and there are no mod-only highlights. Kick's commands and markup need a live check.

**Needs a live check** (none of this was tried on the live sites; nothing was sent to Twitch or Kick): that Twitch's editor takes the typed command and the Enter, that `/delete <id>` is accepted from the web chat, the chat room's prop names for the role, and the mod-only flags.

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
| Link previews | 7 F D | no | no | L | M | later: fetching any site needs a broad host permission |
| Theatre mode tweaks, player tweaks | F B | partly | no | L | S | later: out of chat scope |
| Emote effects (w!, h!, ffzX) | F B D | yes | yes | M | S | later: zero-width overlays already show; flips and widening next |
| Unlisted 7TV emotes blurred | D | yes | yes | S | S | later: needs 7TV's listed flag in the provider data |
| Hidden emotes (right-click to hide) | D | yes | yes | M | S | built (hide emote): right-click one of our emotes in a chat line, "Hide this emote" (a small menu in its own shadow root; Shift or Ctrl with the right button keeps the browser's menu, as does an emote outside chat lines). The list is on this device (storage.local, 200 at most, kept by provider and ID, not name), managed under Emotes and badges → Hidden emotes with Unhide, Unhide all and undo, and changes at once in every open chat. A hidden emote shows as its name or as nothing (setting); the switch "Hide emotes with a right-click" is on by default, and off shows every emote again while keeping the list. A hidden emote shown as its name offers "Show this emote" on right-click. Applied with CSS rules keyed by provider and ID, so nothing is rewritten. Not in the settings backup file (device-only, like the emote menu's favourites) |

## Theme default (decision, 2026/11/19)

The Theme setting starts as "like the system": a first-run user on a light OS gets the light popup, settings and welcome page, and a dark OS gets dark. Settings are stored as a diff against the defaults, so a user who picked Dark before this change has nothing stored for the theme and cannot be told from one who never touched it. Nothing is migrated: those users follow the system until they pick Dark again, which is now stored (`{ theme: 'dark' }`) and kept. Users who chose Light or Like the system keep that.

## Build and store review (decision, 2026/11/19)

`npm run build` writes `dist/chrome` and `dist/firefox` with minified JS (esbuild, through Vite) and minified CSS. No source maps are written, so none is in the packaged zip. The readable source is this repository.

To reproduce the exact build a store reviewer sees: Node 22.12 or newer, then `npm ci` and `npm run build` (one browser: `npm run build -- chrome` or `-- firefox`). Each entry is `src/<name>/index.ts` bundled into one script of the same name (the list is `ENTRIES` in `scripts/build.mjs`); the only third-party code bundled is `re2js` (MIT), pinned in `package-lock.json`. No `eval` or `new Function` appears in the output (the build fails if one does, or if a source map or a looser CSP shows up: `verify` in `scripts/build.mjs`), so the MV3 default content security policy holds.
