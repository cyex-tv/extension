// Page world, Twitch only: answers the emote menu's request (src/site-emotes.ts) by asking
// Twitch which emote sets you can use in this channel, through the page's own Apollo client
// (found as in ./modlogs.ts). We never read, copy or send a token. Only plain fields go back:
// each set's owner (id and name) and its emotes (id, code, kind).
import { type SiteEmotesRequest, SITE_EMOTES_REPLY, SITE_EMOTES_REQUEST, readSiteEmotesRequest } from '../site-emotes';
import { type ApolloLike, doc, field, findClient, varArg, varDef } from './modlogs';

type Props = Record<string, unknown>;
const isProps = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * query CyexTvEmoteSets($channelID: ID!) { channel(id: $channelID) { id self {
 *   availableEmoteSets { id owner { id displayName } emotes { id token type } } } } }
 */
export const EMOTE_SETS_QUERY = doc('CyexTvEmoteSets', [varDef('channelID', 'ID', true)], [
  field(
    'channel',
    [field('id'), field('self', [field('availableEmoteSets', [field('id'), field('owner', [field('id'), field('displayName')]), field('emotes', [field('id'), field('token'), field('type')])])])],
    [varArg('id', 'channelID')],
  ),
]);

/** Twitch's answer as plain sets (the content script checks them again); null when it isn't one. */
export function shapeSets(data: unknown): unknown[] | null {
  const channel = isProps(data) && isProps(data.channel) ? data.channel : null;
  const self = channel && isProps(channel.self) ? channel.self : null;
  if (!self || !Array.isArray(self.availableEmoteSets)) return null;
  return self.availableEmoteSets.flatMap((s) => {
    if (!isProps(s) || !Array.isArray(s.emotes)) return [];
    const owner = isProps(s.owner) && str(s.owner.id) ? { id: s.owner.id, name: str(s.owner.displayName) ?? '' } : null;
    const emotes = s.emotes.flatMap((e) => (isProps(e) && str(e.id) && str(e.token) ? [{ id: e.id, token: e.token, type: str(e.type) ?? '' }] : []));
    return [{ owner, emotes }];
  });
}

export type PageReply = { rid: string; ok: true; sets: unknown[] } | { rid: string; ok: false };

/** Runs one request with `client`; never throws. */
export async function answer(client: ApolloLike | null, req: SiteEmotesRequest): Promise<PageReply> {
  if (!client) return { rid: req.rid, ok: false };
  try {
    const sets = shapeSets((await client.query({ query: EMOTE_SETS_QUERY, variables: { channelID: req.channelID }, fetchPolicy: 'no-cache' })).data);
    return sets ? { rid: req.rid, ok: true, sets } : { rid: req.rid, ok: false };
  } catch {
    return { rid: req.rid, ok: false };
  }
}

/** Listens for the content script's requests (Twitch pages only); returns the way to stop. */
export function listen(d: Document): () => void {
  let client: ApolloLike | null = null;
  const on = (e: Event) => {
    const req = readSiteEmotesRequest((e as CustomEvent<unknown>).detail);
    if (!req) return;
    client ??= findClient(d, [d.querySelector('[data-a-target="chat-input"]'), d.querySelector('[data-test-selector="chat-scrollable-area__message-container"]'), d.querySelector('#root > *')]);
    void answer(client, req).then((reply) => d.dispatchEvent(new CustomEvent(SITE_EMOTES_REPLY, { detail: JSON.stringify(reply) })));
  };
  d.addEventListener(SITE_EMOTES_REQUEST, on);
  return () => d.removeEventListener(SITE_EMOTES_REQUEST, on);
}
