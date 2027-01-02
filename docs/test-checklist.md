# Manual test checklist

About 30 minutes, signed in, in Chrome and in Firefox, before a release. Do it in this order: the top matters most. Stop at the first thing that breaks chat.

Setup: `npm run package`, then unzip into an empty folder and load it with "Load unpacked" (`chrome://extensions`, developer mode), or load `dist/firefox/manifest.json` from `about:debugging` → "Load Temporary Add-on". Open the browser console and the extension's console once; they should show no errors from the extension.

Automated tests cover parsing, settings and most edge cases. This list is for what only a real, signed-in browser shows.

## 1. Install and first run (5 min)

- [ ] A fresh profile: the welcome page opens once. The install prompt names only Twitch, Kick, cyex.tv and the emote providers. On Firefox it also lists browsing activity. Updating from the store version asks for nothing.
- [ ] Skip to the end: "Recent chat history" shows. Allow opens the browser's own prompt and the button then reads "Allowed". Deny in a second profile: nothing changes.
- [ ] Update from the published 0.1.2 (install it from Firefox Add-ons, then load the new build over it): settings stay. 0.1.3 adds two sites (all of twitch.tv, and cyex.tv); note whether the browser asks about them, and whether Chrome switches the extension off until accepted.

## 2. Twitch chat, signed in (8 min)

- [ ] Global and channel emotes show on three channels, including a 7TV-heavy one. Switching channel from the sidebar loads the new set.
- [ ] Badges and name paints show and their tooltips name the provider.
- [ ] Send a message of your own with an emote (your own or a test channel). Tab completes a name, the emote menu opens and inserts, and recall works.
- [ ] Send with Enter and with the Send button: each message goes out once. With a custom command, both send its words, never the command.
- [ ] Type a custom command and pick a name from Twitch's own list with Enter: it fills in the name and sends nothing yet.
- [ ] Tab twice on a word that starts one of Twitch's own emotes: the second Tab shows the next match, and focus stays in the message box.
- [ ] While Tab goes through matches, their pictures show above the box and slide; a click on one picks it, typing closes them.
- [ ] A follower-only or subscriber-only chat you can't write in: nothing of ours is out of place around the message box.
- [ ] A mention of you lights up and, with sound on, chimes once.
- [ ] Open a usercard: paint, badges, facts, messages, notes. Drag it.
- [ ] As a moderator, in your own channel: line buttons, slider and Pin appear and act on a test account.
- [ ] Popout chat works like the channel page. Recent chat history shows above chat once allowed.

## 3. Kick chat, signed in (6 min)

- [ ] Emotes, cyex.tv and 7TV badges and paints show on two channels.
- [ ] Your name is highlighted once Kick knows you are signed in.
- [ ] Kick's own reply and pin menu and our reply button don't cover each other.
- [ ] Usercard: facts, history, drag. Emote card for a Kick emote.
- [ ] Send with Enter and with the Send button, also a message that ends in a Kick emote: each goes out once.
- [ ] Leave the tab in the background for a minute, with a second account writing your name: one alert and one entry in the mentions list per message.
- [ ] Delete a message (a test channel only): its words stay, struck through.
- [ ] A real slow-mode or timeout notice starts the countdown (a test channel only).
- [ ] As a moderator: Pin on a line and the mod actions on the card.
- [ ] Sharp or Rounded and the accent color reach Kick's chat and buttons.
- [ ] On Twitch and Kick, a channel with a pinned message: its emotes are drawn, the sender's own too, the name has their paint and font, and no cyex.tv badge is added. Open and fold it, and change channel.

## 4. Permissions (4 min)

- [ ] Switch on link previews from the menu on a Twitch page: Chrome shows its prompt; Firefox shows "Allow access" in the row and then its prompt. Denying leaves the switch off.
- [ ] Do the same for Translate in the toolbar popup's settings and on the Firefox settings page. Switch both off: the browser's list of granted sites drops them.
- [ ] "Sync favorites": Chrome shows no prompt; Firefox asks for sign-in details and website activity, and refusing leaves it off. Confirm the code at cyex.tv/activate, favorite an emote, see it in a second browser, then disconnect: the favorites stay.
- [ ] Firefox: switch on "Share 7TV presence" and "Help count channel emotes"; each asks for website content, and switching them off gives it back.
- [ ] Take away the extension's access to Twitch in the browser. The popup says so; "Allow on Twitch" brings it back after a reload.
- [ ] Desktop notifications: switch mentions on, get one, click it.

## 5. Firefox only (3 min)

- [ ] Live updates connect: add an emote to your 7TV or cyex.tv set and see it in chat within seconds (websockets under the extension's content security policy).
- [ ] The menu opens from the top bar button (the menu module loads in the content script).
- [ ] cyex.tv/me/settings/dashboard: start counting, chat shows in the totals, clear them.
- [ ] The toolbar popup opens, switches work, settings open from it.

## 6. Looks and links (4 min)

- [ ] Theme Dark and Light: popup, menu over both sites, welcome page, usercard. Nothing is unreadable or moves when clicked.
- [ ] The toolbar icon is clear on a light and a dark toolbar.
- [ ] Menu → Home → Links: help, privacy, source and problem report open the right pages.
- [ ] Switch the extension off for a channel from the popup: that chat is untouched, and back on restores it without a reload.
- [ ] Menu → Extension → Backup: export (over a site it opens the settings page, which saves the file), reset, import.
- [ ] A busy chat scrolls smoothly after ten minutes.
- [ ] An offline Twitch channel with a cyex.tv offline screen: it loops silently under Twitch's buttons, and goes at once when you change channel or it goes live. Still and Off apply without a reload.
