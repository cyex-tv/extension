# Manual test checklist

Run in Chrome and in Firefox, each on Twitch and on Kick, before a release. Load the build from `dist/chrome` or `dist/firefox` (see the README). Tick each line per browser and site.

## Appearance and navigation

- [ ] Open Extension → Look in the popup’s settings page and in the chat dialog. Switch between System, Light and Dark. Compare Rounded and Sharp. Check keyboard focus and resize across 640px with the sidebar open.
- [ ] Check native Twitch styling by default. Try Sharp on Home, Browse and a channel. Compare avatars, thumbnails, search, menus and chat in both themes. Check that toggles and status dots remain distinct and Rounded restores native corners. Try black and white accents, disabled Chat, keyboard focus, forced colors and channel opt-out. Check Follow, selected tabs, analytics links and dashboard navigation. Confirm disabling the accent restores Twitch colors.
- [ ] Check expanding and collapsing settings groups with normal and reduced motion. Verify keyboard navigation skips folded controls.
- [ ] On a mock usercard, open and close Nickname and notes. Try account facts, role lists, recent messages and custom actions.
- [ ] Test Satorino with permission granted and denied. Confirm the default and mirror 7TV URLs for animated and static images. Verify private and active presence using mocks only.
- [ ] Verify that Kick keeps its native chat buttons. Export and reimport mock settings and check the appearance choices.

## Chat

- [ ] In a mixed sidebar, hide recommendations and check followed channels stay visible. Change the site theme and confirm the selection survives.
- [ ] Hide subscriptions, then check a shared watch streak, raid and announcement stay visible. Try the separate raid and streak switches. Undo each switch and verify the same native rows return. A highlight changes a row that Twitch supplies. It cannot recover a notice Twitch never delivered.

- [ ] Global emotes of each provider show in chat (7TV, BTTV, FFZ on Twitch; 7TV on Kick; cyex.tv on both once live).
- [ ] A channel's own emotes show, on at least three Twitch channels and two Kick channels.
- [ ] Switching channels in the same tab (Twitch's sidebar) loads the new channel's emotes; the old ones stop matching.
- [ ] Popout chat (`/popout/<channel>/chat`) works as well as the channel page.
- [ ] An emote added to or removed from the channel's 7TV or cyex.tv set shows (or stops) in new messages within a few seconds, without a reload.
- [ ] After the network drops and comes back, live updates resume (within a minute).
- [ ] Words are matched whole and case-sensitive: `catJAM!` and `catjam` stay text.
- [ ] Links and @mentions are never rewritten, even when they contain an emote name.
- [ ] The site's own emotes (Twitch emotes, Kick emotes) are untouched.
- [ ] A zero-width emote after an emote sits on top of it; at the start of a message it shows on its own.
- [ ] Hovering an emote shows its name, provider and author.
- [ ] Copying a message with emotes pastes the words as typed.
- [ ] Emotes are as tall as the site's own (28 px) and don't shift the line when they load.

## Badges

- [ ] cyex deck supporter badges, BTTV and FFZ badges show before the name on Twitch, each tooltip naming its provider.
- [ ] Each badge provider's switch hides its badges in new messages.
- [ ] 7TV badges and name paints show for 7TV users in a busy channel (gradients, pictures, shadows), on Twitch and Kick; with 7TV's own extension installed they're left to it.
- [ ] cyex.tv cosmetics (needs the cyex.tv server running, or the mock API, and a granted badge and paint): with a chatter whose account owns and shows a badge and a paint (grant them in the cyex.tv admin, then pick them in the account page), their messages show the badge (18 px, tooltip "name" then "cyex.tv") before the name and the paint on the name, on Twitch and Kick. Check a gradient, a repeating one with a shadow, and an image paint.
- [ ] Changing the selection or editing the paint on cyex.tv updates names already in chat within a few seconds, without a reload; deleting the paint or revoking it takes it off.
- [ ] With "Animations" off, animated badges and image paints show their first frame. With "Readable colours" on, painted names are left alone. The "cyex.tv" row under Badges and paints (on by default) hides the badges and paints in new messages and stops the lookups (nothing to api.cyex.tv/v1/cosmetics in the network tab).
- [ ] A chatter with both a cyex.tv paint and a 7TV paint shows the cyex.tv one; badges from both providers show side by side.

## Personal emotes (cyex.tv)

- [ ] A chatter with a personal set sees their personal emotes in their own messages only.
- [ ] In a channel that turned personal emotes off, they don't show.
- [ ] Event sets (needs the platform with event sets deployed): a chatter who earned an event set shows its emotes in their messages after their personal ones; the tooltip says "Event: <set name>". With two event sets holding the same name the newer one wins; with a personal emote of that name the personal one wins. In a channel with personal emotes off they don't show.
- [ ] Granting, claiming or revoking an event set for a chatter in chat changes their next messages within a few seconds, without a reload; staff adding an emote to the event set shows it on the next lines.
- [ ] Switching the global set in the admin (now, or by schedule) changes the global emotes in an open chat within a few seconds, without a reload.

## Settings

- [ ] Each emote provider can be switched off; its emotes disappear without a reload.
- [ ] "Animations off" shows still pictures; "on hover" animates only the emote under the pointer.
- [ ] Switching the extension off for a channel leaves that chat untouched.
- [ ] With subscription hiding and emotes on, disable a channel from the popup. Check that original text, native emotes, subscriptions and reply controls are visible. Visit another enabled channel in the same tab and go back twice. Check that the settings menu stays available, and that re-enabling the channel restores your choices without reloading.

## Blocked users

- [ ] Block a test account on Twitch (and on Kick) and have it post: note whether the site itself still shows its messages in chat. If it does, the site's blocked list is not honoured by the extension; "Hide people locally" under Ignores is the way (see docs/features.md for why the site's list isn't read).

## Animate only when focused

- [ ] Settings → Emotes and badges → "Animate only when focused" is off by default; with Animations "On" and this on, animated emotes, animated cyex.tv badges and cyex.tv image paints move while the chat window is in front.
- [ ] Click into another window (or switch tabs): within a moment they show their first frame; new messages in the background draw frozen. Come back: they move again, new and old alike. A popout chat in its own window follows its own focus.
- [ ] With Animations "On hover" or "Off" the switch changes nothing. 7TV paints keep moving (they have no still). Switching the setting off while frozen leaves nothing stuck.

## Hidden emotes

- [ ] Right-click a cyex.tv, 7TV, BTTV or FFZ emote in a chat line (Twitch and Kick): a small menu shows its picture, name and provider with "Hide this emote" and the browser's menu doesn't open. Shift or Ctrl with the right button gives the browser's menu; right-clicking text, a native emote or an emote in the emote menu is untouched.
- [ ] Picking it turns that emote into its name in every message already on screen and in new ones (all channels, both sites); Esc, a click elsewhere, scrolling and Tab close the menu without hiding. Right-clicking the name shows "Show this emote".
- [ ] Settings → Emotes and badges → Hidden emotes lists it with its picture, "Unhide" brings it back (with Undo); "Unhide all" asks nothing but offers Undo. Setting "A hidden emote shows as" to Nothing removes it from the line altogether. Another tab's change shows without a reload, in chat and on the settings page.
- [ ] Turning the switch off shows all emotes again and keeps the list; turning it on hides them again. Two emotes with the same name from different providers hide separately.
- [ ] Light and dark theme: the menu follows the Theme setting; at 375 px wide the settings list fits.

## Repeated messages

- [ ] Settings → Chat → Repeated messages is Off by default; with Off nothing changes in a busy chat.
- [ ] With Count, in a chat where several people post the same thing ("1", "KEKW", "gg"): the first message gets a "×3"-style counter, the others disappear. "Count and dim" keeps them, faded. Different capitalisation, extra spaces, trailing "!" and "KEKW KEKW KEKW" against "KEKW" fold together; two different sentences don't.
- [ ] Your own message is never folded and doesn't start a group; a message that mentions you or is highlighted stays visible with its colour; the same person posting twice isn't folded.
- [ ] Time out the first message of a folded group: the repeats show again and the counter goes. The counter's tooltip says how many times and never names anyone. At 20 seconds without a repeat a new copy starts a new group. Switching the setting back to Off removes counters and shows every message again.

## Selector check

- [ ] Popup → "Check this page's selectors" (on a channel and on a Twitch or Kick page that isn't one, like the directory) opens the panel at the top right and closes the popup; Alt+Shift+H opens and closes it as well (if the key is taken, set it under the browser's extension shortcuts).
- [ ] Every chat hook shows "found" with a count in a live chat (messages, text, name, timestamp slot, badge slot on Twitch, message box signed in, button slot); deleted notice, claim button and user card show "not found" until one appears (time out a test message, wait for a bonus, open a card, then Refresh).
- [ ] Each "Hide" part visible on the page shows "found" with a count and which selector matched; parts not on the page say "not found on this page". Walk the live page (hype train, prediction, gift banner, pinned message, whispers) and note any key whose part is visible but reads "not found": that selector needs a fix in src/sites.
- [ ] "Not found" filter, Refresh (after the page changed), Esc and the close button work; focus returns to where it was. Light and dark theme follow the Theme setting. At 375 px wide the panel fits without sideways scrolling.
- [ ] "Copy report" puts JSON on the clipboard (paste it somewhere): version, site, page kind, day, hooks and hide parts with counts; no chatter names, messages or channel names.

## Welcome page

- [ ] A fresh install (load unpacked into a new profile) opens "Welcome - cyex.tv" in a new tab once; reloading the extension or updating it doesn't open it again.
- [ ] Step 1 lists cyex.tv, 7TV, BetterTTV and FrankerFaceZ, all on. Step 2 has "Keep Twitch as it is" (picked) and "Clean Twitch", then Readable name colors (on) and Timestamps (off). Step 3 says where settings are and links to cyex.tv.
- [ ] "Skip, use defaults" is on steps 1 and 2 and leaves every setting as it was; "Save and finish" applies the picks (Clean Twitch hides the Prime, Bits and Ad-Free buttons, Stories, Viewers also watch, leaderboard, Hype Chat, gift banners, celebrations, first-time chatter prompt).
- [ ] Keyboard only: Tab reaches every control in order, Space toggles, arrows move between the two presets, Enter presses buttons; after each step focus lands on its title. A screen reader reads "Step 2 of 3" and the title.
- [ ] With reduced motion on, steps appear without a fade. At 375 px nothing scrolls sideways and "Next" is a full-width button on top.
- [ ] Twitch and Kick chat work the same whether the page was finished, skipped or just closed.
- [ ] Settings → Extension → "Show the welcome page" opens it again; picking "Keep Twitch as it is" there doesn't undo parts you hid yourself.
- [ ] Settings → Extension → Theme: Dark, Light and Like the system change the popup, settings and welcome page (no flash of the other theme on open).

## Settings page

- [ ] "All settings" in the popup opens the settings page in a tab; its sidebar has three groups: Chat (Chat, Emotes and badges, Highlights, Ignores, Usercard), Page (Hide on Twitch, Hide on Kick, Channels) and Extension (About). The open page is bold with an accent icon, no filled box; picked options in segmented controls are bold accent text.
- [ ] Search (top of the sidebar) finds settings on every page by name, hint or group ("prime", "side bar", "nickname"), shows them grouped as "Page · Section" and works in place; Esc clears it; nothing found says so.
- [ ] A section with a changed setting shows "Reset" by its title; it puts only that section back and offers Undo in a note at the bottom for a few seconds.
- [ ] Keyboard: toggling a switch with Space keeps focus on it; Tab order runs sidebar then page.
- [ ] About → Backup: Export downloads `cyextv-settings-YYYY-MM-DD.json` (only changed settings, plus nicknames and notes); Import of that file restores them (with Undo); importing another JSON file or a non-JSON file says why and changes nothing. "Reset everything" asks for a second click and keeps nicknames and notes.
- [ ] Chat → Keyboard lists every shortcut.
- [ ] At 375 px the sidebar becomes a search box and a scrolling row of pages; nothing scrolls sideways.
- [ ] A change on the settings page applies to open chats without a reload, and survives closing the browser.
- [ ] Rules (Highlights → Words, Ignores → Words) can be added, edited and removed; an empty pattern isn't saved.
- [ ] Changing any setting keeps highlights, timestamps and hidden messages on the lines already in chat.

## Chat looks

- [ ] Timestamps on: each line starts with a dim time (24h `09:05`, 12h `9:05 am`, seconds when on); hovering shows `YYYY/MM/DD HH:mm:ss`. On Kick it sits after Kick's own clock.
- [ ] Deleted messages (strike, faded, hidden): a mod deletes a line, the text stays with a `(deleted)` note and the site's own notice is hidden. On Kick this relies on its struck-through notice; check it on a live deletion.
- [ ] Deleted set to "site": the site's own notice shows, nothing of ours is added.
- [ ] Readable colours: a dark blue name on dark chat gets lighter; on a light theme dim yellow gets darker; 7TV paints are untouched. Off restores the original colours.
- [ ] Alternate lines, separators and font size each apply on their own and together; stripes do not jump while old lines scroll off.
- [ ] Last read: switch tabs, new messages arrive, switch back: a red line sits under the last message you saw. With no new messages, no line.

- [ ] Font (System, Serif, Mono), line height (100 to 200 %) and compact lines change chat text only; "Like the site" and an empty field go back.
- [ ] A message ending in an invisible character (paste `KEKW` plus U+E0000, as 7TV sends to beat "duplicate message") shows the emote. Family emoji (👨‍👩‍👧) and Persian text with ZWNJ look as before. Zalgo text stays inside its line.

## Highlights and ignores

- [ ] A message with your name (as `@name` or `name`) gets a blue tinted line with a bar on its left; your own messages never count as mentions.
- [ ] A word rule colours the line (red by default); with "colour only the words" just the matched words are marked and the line stays plain.
- [ ] A rule's own colour wins; a person rule (purple by default) colours that person's messages; the order is your name, people, words, first messages, your own.
- [ ] On Twitch a first message is green with a small "First message" row above it (Kick has no flag, so none there).
- [ ] "Your own messages" tints your lines when on; people in "Never highlight" (a bot) never light up or ping.
- [ ] With sounds on, a mention or a rule with sound plays a soft two-note chime, at most one every 1.5 s, also in a background tab; nothing plays for the messages already in chat at load.
- [ ] Before you have clicked on the page the chime may be blocked; after the first click it works.
- [ ] Highlights → Sound: Chime, Ping and Pop each sound different; volume 0 plays nothing, 100 is loud but not clipped.
- [ ] Mentions list: with someone mentioning you live, the popup's "Mentions" section lists it (sender, channel, "now"), newest first, at most 5 shown; clicking one opens the channel in a new tab; Clear empties it. Messages already on the page at load don't count. Off: the section is gone.
- [ ] A broken regex in a word rule does nothing (no error, chat keeps going).
- [ ] A hidden person's messages disappear (also with the extension's other features on); turning them off brings them back.
- [ ] An ignore rule set to "hide" hides the whole message; otherwise the words become `***` (or your swap), while emotes, @mentions and links in the same message stay as they were.
- [ ] Your own messages are never hidden or swapped.
- [ ] Changing a rule on the settings page applies to new messages without reloading.

## Writing

- [ ] Twitch and Kick: type `kap` and press Tab; the best emote fills in with a space. Tab again cycles, Shift+Tab goes back, any other key ends it.
- [ ] A word typed exactly as an emote stays itself on the first Tab, then cycles.
- [ ] `@` then Tab completes only chatters seen in chat and keeps the `@`. With "comma after a name" on, a chatter as the first word becomes `@name, `.
- [ ] With nothing to complete (or an empty word), Tab does what the site does.
- [ ] Accents are ignored: `cafe` finds `café`. `ph` finds `peepoHappy`.
- [ ] The emote button sits by the message box (tooltip "Emotes (Alt+E)"), survives chat re-renders and channel switches, and the panel fits small windows.
- [ ] Menu: tabs Favorites, then 7TV, BetterTTV, FrankerFaceZ (and cyex.tv) that have emotes; the last tab is remembered after a reload.
- [ ] Search finds by letters in order; Enter inserts the first match; Esc closes; arrows move in the grid; Enter inserts the focused emote.
- [ ] Clicking an emote adds `name ` at the caret (space before it when needed); right-click toggles a favourite (star mark); most used appears under Favorites.
- [ ] With animations off the menu shows still pictures. Outside click and a channel change close the panel.
- [ ] Settings page: switching Tab completion or the emote menu off removes the Tab handling or the button at once.

## Emote clicks

- [ ] Clicking one of our emotes in chat adds `name ` to the message box at the caret (Twitch and Kick); "Copies its name" copies it and shows a small "Copied name" note at the bottom; "Nothing" leaves clicks alone. The site's own emotes and Ctrl/Cmd clicks are untouched.
- [ ] Emote size 200 % makes our emotes twice as tall without shifting lines on load.

## Usercard and shortcuts

- [ ] Compare direct and wrapped Twitch action rows at 280, 300 and 342 CSS pixels. Gift a Sub, Follow, Whisper and More have equal 26px border boxes and identical top and bottom edges. Check the labels and icons at 100% and 125% zoom, including disabled and following states.
- [ ] On a short and a wrapped line, hover and tab to Reply. It follows the text and opens the native composer once. Check the hide switch and confirm there is no Copy action. No message needs to be sent.
- [ ] In a mock chat, change the viewer from a regular user to a moderator and back. Pin appears once at the upper right and disappears on role loss. Check touch, keyboard, the channel disable switch and protected senders.

- [ ] Twitch: click a chatter's name; their card gets a "Messages" section at the bottom with a count and their latest 10 messages since you opened the chat, newest first, `HH:mm` before each. Readable on dark and light themes.
- [ ] A chatter with no messages seen shows "No messages from them since you opened this chat."; a message they send while the card is open appears in it.
- [ ] Opening another chatter's card (or the same card element reused) shows that chatter's messages, never doubled sections.
- [ ] Switching channel starts the lists empty. Messages with emotes show their text names, and nothing in a message is read as markup.
- [ ] Kick (needs a live check, the selector is a best guess): click a chatter's name in chat; the popup gets the same section. If not, note the popup's markup for `userCard()` in src/sites/kick.ts.
- [ ] With the setting off, no section appears; turning it off with a card open removes it.
- [ ] The card shows "Your notes" (nickname, note) above Messages. Type a nickname, press Enter: their name in chat shows it at once (also on older lines), hovering shows the real name and the note (Twitch). Typing isn't interrupted while they chat. Settings → Usercard → Nicknames and notes lists them; editing or removing there updates open chats without a reload. Kick: the nickname shows, the site's tooltip stays.
- [ ] Alt+E opens and closes the emote menu (once the emote menu is built); no effect with Ctrl or Cmd held.
- [ ] "/" outside any text box focuses the message box and doesn't type a slash; inside the message box, search fields or other inputs it types a slash as usual.
- [ ] Shortcuts off: Alt+E and "/" do nothing.

## Offline screens

- [ ] An offline Twitch channel with a screen: it loops silently in the home box and the chat tab's player, in theatre mode and full screen, under Twitch's buttons. Twitch's picture stays until it starts.
- [ ] It goes at once when you open another channel or the channel goes live. Nothing on a channel playing a past video, or one without a Twitch offline picture.
- [ ] System reduced motion: the still picture with a play button (mouse, Tab and Space). Still and Off apply without a reload.
- [ ] Selector check: "Offline picture" is found on an offline channel that has one.

## Hide on Twitch and Kick

- [ ] Settings page: "Hide on Twitch" lists side bar, top bar, under the stream, over chat, in chat, by the message box and player groups, each switch with a one-line hint; "Hide on Kick" lists its own. All start off.
- [ ] On a live Twitch channel, switch each one on and check its part goes (and comes back when switched off, without a reload): side bar whole/followed/recommended/viewers also watch/stories; Prime crown, Get Bits, Get Ad-Free; whisper windows; viewer count, subscribe and gift buttons, bell, unfollow heart, about and panels; community highlights, Hype Train, a prediction and a poll, pinned Hype Chat, leaderboard, gift banners, chat header; welcome message, sub/gift/raid notices, cheer pictures, reply arrow, first-time chatter prompt; bits, Hype Chat and points by the message box; player extensions, celebrations, title bar on hover, clip button. Selectors are in `src/sites/twitch.ts` (`TWITCH_HIDE_SELECTORS`); a miss means adding the new selector first in its list.
- [ ] Same on Kick for `KICK_HIDE_SELECTORS` in `src/sites/kick.ts`: side bar whole/following/recommended, pinned message, predictions and polls, gift banners, gift leaderboard, Kick's emote button (ours stays), Kicks button.
- [ ] With parts hidden the page has no empty gaps where they were, and the layout doesn't jump when switching (it's one class on `<html>`; inspect: `cyextv-hide-…` classes and one `#cyextv-hideClutter` style).
- [ ] Chat keeps working while parts are hidden (no React errors in the console); "Claim bonus points" still claims with the points hidden.
- [ ] Auto-claim (off by default): with it on, the points bonus chest is claimed within about 5 s of appearing, also in a background tab, and never clicked twice within 10 s. With 7TV, BTTV or FFZ installed it stays off unless "draw anyway" is on.
- [ ] Rich tooltips: hovering one of our emotes shows the card (big picture, name, provider and author) with no native tooltip; zero-width overlays are listed below; it flips below near the top of the window, stays inside the viewport at the edges, and disappears on mouse out and on scroll. No fade with reduced motion.
- [ ] With "Tooltips" off in settings, no card and no native tooltip.

## Coexistence

- [ ] With the 7TV, BTTV or FFZ extension installed, that provider's emotes are left to it by default (no doubled pictures); turning on "draw anyway" brings them back.
- [ ] With any of them installed, the features they also have (emote menu, Tab completion, deleted messages, name colours) are left to them: one emote menu button, one Tab handler.

## Robustness

- [ ] Offline or with a provider's API failing, chat still works and the other providers still show.
- [ ] A busy chat (a channel with thousands of viewers) scrolls smoothly; CPU stays where it is without the extension.

## Deck parity, chat (2026/11/30)

- [ ] Twitch: with the pointer over chat it holds still and a pill counts new lines; leaving (or clicking the pill) goes back to live chat. Twitch's own "Chat paused" footer doesn't show at the same time. Holding Alt does the same. Scrolling up yourself while paused stays where you put it.
- [ ] Twitch: switching channels inside the page (no reload) keeps emotes and highlights on the new chat within a second; theatre mode and the popout chat too.
- [ ] Twitch: a reply to one of your messages, a "Highlight my message" redemption, a sub or resub, an /announce line and a shared watch streak each get their built-in colour.
- [ ] A rule with "Only when" channels, role, first message or live/offline applies only there; a silent chat never chimes or notifies.
- [ ] A word rule with Look-alike letters on catches the same word in Cyrillic or fancy letters.
- [ ] A channel editor adds, removes or renames a 7TV emote: a line says so in chat within a few seconds.
- [ ] Typing someone's name without @ underlines it (Chrome, recent Firefox); clicking it opens their card.
- [ ] Your colour for a name (user card, "Name colour") shows on their name, and "Default" takes it off.
- [ ] Ctrl+H hides or shows near-duplicates (a short note says which); Alt+Up picks the newest line, R replies with Twitch's own reply, M mentions, C copies, P pins (as a mod), Esc lets go.
- [ ] Timestamps on: lines that arrive have our time and not Twitch's as well (Twitch's "Show timestamps" on too).
