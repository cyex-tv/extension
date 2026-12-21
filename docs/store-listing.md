# Store listing (draft)

Text for the Chrome Web Store and Firefox Add-ons, for the owner to submit once `docs/test-checklist.md` passes in both browsers. Screenshots come from that run: real chats, made-up names where people show (cyex-design imagery rule), dark and light.

## Name

cyex.tv

## Summary (132 characters at most)

Emotes, badges and name paints from cyex.tv, 7TV, BTTV and FFZ in Twitch and Kick chat. Each one can be switched off.

## Description

Shows the emotes people type in Twitch and Kick chat, from cyex.tv, 7TV, BetterTTV and FrankerFaceZ, as pictures instead of words, and adds the chat tools of cyex deck to the browser.

Emotes:
- Global and channel emotes from cyex.tv, 7TV, BTTV and FFZ, matched as whole words. Links, mentions and the sites' own emotes are left alone.
- Kick's own emotes and the channel's, in the emote menu next to the others.
- Personal cyex.tv emotes in their owner's own messages, where the channel allows them.
- Zero-width emotes on top of the emote before them, and cyex.tv emote modifiers: type KEKW+w for a wide emote, +f to flip it, +rb for a rainbow. The channel decides whether they show.
- Changes to a channel's cyex.tv or 7TV emotes show up within seconds, without a reload.
- Hovering an emote shows its name, where it comes from and who made it.

Badges and name paints:
- cyex.tv badges and name paints, cyex deck supporter badges, 7TV, BTTV and FFZ badges, and 7TV paints, updated live.
- Optional extra badge sets: FFZ:AP, Chatsen, DankChat and Chatterino Homies.

Chat tools (each with its own switch):
- Choose sharper corners across Twitch and the extension, or keep Twitch’s original look. Choose an accent for Twitch buttons, links and dashboard controls.
- Highlights, ignores, nicknames and notes on people, kept in your browser.
- A fuller user card: badges, chat colour, and optional lookups of account facts and roles in other channels.
- Recent chat history when you open a channel, link previews, a Translate button on each line, and desktop notifications for mentions and channels going live.
- Mod tools: buttons on each line, ban on a name click, mod and VIP buttons, ad breaks.
- Streamer mode, hides for the parts of Twitch and Kick you don't use, player stats and chat replay on past broadcasts.

Your choices:
- Switch each provider's emotes, and each provider's badges, on or off.
- Pick which provider wins when two use the same name.
- Animations on, off, or only while you hover.
- Switch the extension off for any channel.
- With the 7TV, BTTV or FFZ extension installed, that provider is left to it unless you say otherwise.

Privacy:
- No sign-in. You can opt in to help estimate channel emote use. Only the platform, channel ID, emote IDs and totals are shared for this feature, without chat text or viewer names.
- To load the right emotes and badges, it asks the providers' public APIs (api.cyex.tv, 7tv.io, api.betterttv.net, api.frankerfacez.com, and api.cyex.app for cyex deck badges) for the open channel's lists and the badges of the people chatting, without cookies. Optional Satorino badges use satorino.satos.cc. You can switch 7TV images to cdn.lilb.dev. If you enable 7TV presence, 7TV receives account and channel identifiers for cosmetics on join and public presence when you chat.
- Recent history, link previews, translation, user card lookups, extra badge sets and desktop notifications are off until you switch them on; each asks the browser for its own permission then, and says in its setting what it sends where.
- Your settings stay in your browser's own storage.

Free and open source (AGPL-3.0): https://github.com/cyex-tv/extension

Not affiliated with, endorsed by, or sponsored by Twitch, Kick, 7TV, BetterTTV or FrankerFaceZ.

## Category

Chrome: Social & Communication. Firefox: Social & Communication.

## Permissions, as the stores ask them to be justified

- `storage`: keeps your settings.
- `activeTab`: lets the popup see which channel is open when you click the toolbar button, to switch the extension off there.
- Host access to the providers' APIs loads emote and badge lists. On Twitch usercards the extension can look up a custom profile picture by Twitch ID on cyex.tv and request public cosmetics by login from 7TV. You can turn off profile pictures and other card features under Users → Usercard.

Optional, asked for only when you switch the feature on in the settings (nothing at install):
- `recent-messages.zneix.eu`: Recent history. Gets the last messages of the Twitch chat you open (the channel's name is sent).
- `logs.cyex.app`: Recent history's "Fill gaps from logs.cyex.app". Gets a channel's recent public chat lines when the history service has none.
- `embed.cyex.app` and `braize.pajlada.com`: Link previews. The link you hover in chat is sent to the preview source you picked (cyex's resolver, with Chatterino's for other sites, or Chatterino's alone), which answers with its title and picture. The extension never opens the link itself.
- `translate.googleapis.com`: the Translate button. Sends the one message you pressed it on to Google Translate.
- `notifications`: desktop notifications when someone mentions you, or (if you switch it on) when a channel you follow on Twitch goes live or new items show under Twitch's notification bell. Shown by your system; nothing is sent anywhere.
- `api.ivr.fi`: the user card's "Look people up on api.ivr.fi". Gets public facts about the person whose card you opened (account age, followers, Partner or Affiliate, verified bot, last stream, sub status and follow age in that channel). Their login and the channel's login are sent; nothing about you.
- `roles.tv`: the user card's "Roles in other channels". Gets where the person whose card you opened is mod, VIP, founder or artist. Their numeric Twitch ID is sent.
- `api.ffzap.com`, `raw.githubusercontent.com`, `flxrs.com`, `chatterinohomies.com`, `itzalex.github.io` and `satorino.satos.cc`: the extra badge sets (FFZ:AP, Chatsen, DankChat, Chatterino Homies and Satorino), one switch each. Downloads that set's public list of badges and who wears them; nothing is sent. On raw.githubusercontent.com only Chatsen's one data file is ever fetched.
- Content scripts on twitch.tv and kick.com: to draw emotes and badges in chat and apply optional Twitch appearance settings. The page bridge reads sender and channel IDs. It also reads the signed-in viewer ID when 7TV presence is enabled.

## Single purpose (Chrome)

Customize how you read and participate in Twitch and Kick chat with emotes, badges, name paints, filters, message tools and chat controls.

## Data declaration (Firefox manifest)

Built into the manifest by `scripts/manifest.mjs` (owner decision 2026/12/11), shown by Firefox 140+ at install:
- Required: `browsingActivity`. Loading a channel's emotes tells the providers which channel is open.
- Optional: `websiteContent`. It is asked for with the switch of link previews, Translate or the user card lookups (each sends what's on the page to another service), and given back when the last of them goes off.

## Data use (Chrome's privacy form)

Before submission, reconcile the privacy form with the permissions above and the public privacy policy. Channel and user IDs go to providers for chat features. Optional services may receive links, message text or account identifiers. Describe these transfers even when the extension stores settings locally.
