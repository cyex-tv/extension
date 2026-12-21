// Page world, Twitch only: answers the content script's user-card request (src/modlogs.ts) by
// running Twitch's own viewer-card mod-logs query through the page's own Apollo client. The
// client is found the way the other reads here find React props: on the ApolloProvider above
// the page's components. We never read, copy or send a token; the page's client adds its own
// headers, and Twitch decides who gets an answer (mods, the broadcaster, your own card).
// Only plain fields go back: message id, time, text, the Twitch emote ids in it, deleted.
import { type ModLogsError, type ModLogsRequest, MODLOGS_REPLY, MODLOGS_REQUEST, readRequest } from '../modlogs';
import { fiberOf } from './react';

type Props = Record<string, unknown>;
const isProps = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v);

export type ApolloLike = {
  query(options: { query: unknown; variables: Record<string, unknown>; fetchPolicy: string }): Promise<{ data?: unknown }>;
};

const isClient = (v: unknown): v is ApolloLike => isProps(v) && typeof v.query === 'function' && typeof v.watchQuery === 'function' && 'cache' in v;

/** The client on an ApolloProvider (`client`) or its context provider (`value.client`). */
function clientIn(p: unknown): ApolloLike | null {
  if (!isProps(p)) return null;
  if (isClient(p.client)) return p.client;
  if (isProps(p.value) && isClient(p.value.client)) return p.value.client;
  return null;
}

type Fiber = { memoizedProps?: unknown; return?: Fiber | null; child?: Fiber | null };

/** Up from `el` (the provider sits above every component), then down from the React root. */
export function findClient(doc: Document, from: (Element | null)[]): ApolloLike | null {
  for (const el of from) {
    let f = el ? (fiberOf(el) as Fiber | null) : null;
    for (let i = 0; f && i < 3000; i++, f = f.return ?? null) {
      const c = clientIn(f.memoizedProps);
      if (c) return c;
    }
  }
  const root = doc.getElementById('root');
  const key = root ? Object.keys(root).find((k) => k.startsWith('__reactContainer$')) : undefined;
  let f = key ? ((root as unknown as Record<string, Fiber>)[key] ?? null) : null;
  for (let i = 0; f && i < 200; i++, f = f.child ?? null) {
    const c = clientIn(f.memoizedProps);
    if (c) return c;
  }
  return null;
}

// --- The query documents, as GraphQL syntax trees (no parser on the page to lean on) ------------

const name = (value: string) => ({ kind: 'Name', value });
const set = (selections: unknown[]) => ({ kind: 'SelectionSet', selections });
export const field = (n: string, selections?: unknown[], args: unknown[] = []) => ({
  kind: 'Field',
  name: name(n),
  arguments: args,
  directives: [],
  ...(selections ? { selectionSet: set(selections) } : {}),
});
const on = (type: string, selections: unknown[]) => ({ kind: 'InlineFragment', typeCondition: { kind: 'NamedType', name: name(type) }, directives: [], selectionSet: set(selections) });
export const varArg = (n: string, v: string) => ({ kind: 'Argument', name: name(n), value: { kind: 'Variable', name: name(v) } });
const intArg = (n: string, v: number) => ({ kind: 'Argument', name: name(n), value: { kind: 'IntValue', value: String(v) } });
export const varDef = (n: string, type: string, required: boolean) => {
  const named = { kind: 'NamedType', name: name(type) };
  return { kind: 'VariableDefinition', variable: { kind: 'Variable', name: name(n) }, type: required ? { kind: 'NonNullType', type: named } : named, directives: [] };
};
export const doc = (op: string, vars: unknown[], selections: unknown[]) => ({
  kind: 'Document',
  definitions: [{ kind: 'OperationDefinition', operation: 'query', name: name(op), variableDefinitions: vars, directives: [], selectionSet: set(selections) }],
});

export const PAGE_SIZE = 100;

/**
 * query CyexTvUserCardMessages($channelID: ID!, $senderID: ID!, $cursor: Cursor) {
 *   viewerCardModLogs(channelID: $channelID, targetID: $senderID) {
 *     messages(first: 100, after: $cursor) { ... on ViewerCardModLogsMessagesConnection {
 *       edges { cursor node { ... on ViewerCardModLogsChatMessage { id sentAt isDeleted
 *         content { text fragments { text content { ... on Emote { id } } } } } } }
 *       pageInfo { hasNextPage } } } } }
 */
export const MESSAGES_QUERY = doc('CyexTvUserCardMessages', [varDef('channelID', 'ID', true), varDef('senderID', 'ID', true), varDef('cursor', 'Cursor', false)], [
  field(
    'viewerCardModLogs',
    [
      field(
        'messages',
        [
          on('ViewerCardModLogsMessagesConnection', [
            field('edges', [
              field('cursor'),
              field('node', [
                on('ViewerCardModLogsChatMessage', [
                  field('id'),
                  field('sentAt'),
                  field('isDeleted'),
                  field('content', [field('text'), field('fragments', [field('text'), field('content', [on('Emote', [field('id')])])])]),
                ]),
              ]),
            ]),
            field('pageInfo', [field('hasNextPage')]),
          ]),
        ],
        [intArg('first', PAGE_SIZE), varArg('after', 'cursor')],
      ),
    ],
    [varArg('channelID', 'channelID'), varArg('targetID', 'senderID')],
  ),
]);

/** query CyexTvUserCardId($login: String!) { user(login: $login) { id } } */
export const USER_ID_QUERY = doc('CyexTvUserCardId', [varDef('login', 'String', true)], [field('user', [field('id')], [varArg('login', 'login')])]);

// --- Reading the answer ---------------------------------------------------------------------------

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Twitch's answer as the plain lines the content script takes (it checks them again). */
export function shapeMessages(data: unknown): { lines: unknown[]; cursor: string | null; more: boolean } | null {
  const logs = isProps(data) && isProps(data.viewerCardModLogs) ? data.viewerCardModLogs : null;
  const conn = logs && isProps(logs.messages) ? logs.messages : null;
  if (!conn || !Array.isArray(conn.edges)) return null;
  const lines: unknown[] = [];
  let cursor: string | null = null;
  for (const e of conn.edges) {
    if (!isProps(e)) continue;
    cursor = str(e.cursor) ?? cursor;
    const n = isProps(e.node) ? e.node : null;
    if (!n || !str(n.id) || !str(n.sentAt) || !isProps(n.content)) continue;
    const parts = Array.isArray(n.content.fragments)
      ? n.content.fragments.flatMap((f) => {
          if (!isProps(f) || typeof f.text !== 'string') return [];
          const emote = isProps(f.content) ? str(f.content.id) : null;
          return [emote ? { text: f.text, emote } : { text: f.text }];
        })
      : [];
    lines.push({ id: n.id, sentAt: n.sentAt, text: str(n.content.text) ?? '', deleted: n.isDeleted === true, parts });
  }
  const more = isProps(conn.pageInfo) && conn.pageInfo.hasNextPage === true;
  return { lines, cursor, more: more && cursor !== null };
}

export function shapeUserId(data: unknown): string | null {
  const id = isProps(data) && isProps(data.user) ? data.user.id : null;
  return typeof id === 'string' && /^\d{1,20}$/.test(id) ? id : null;
}

/** What goes back on the event (as JSON); the content script reads it with `readReply`. */
export type PageReply =
  | { rid: string; ok: true; userId: string; lines: unknown[]; cursor: string | null; more: boolean }
  | { rid: string; ok: false; error: ModLogsError; userId: string | null };

/** Runs one request with `client`; never throws. */
export async function answer(client: ApolloLike | null, req: ModLogsRequest): Promise<PageReply> {
  if (!client) return { rid: req.rid, ok: false, error: 'no-client', userId: req.targetID };
  let userId = req.targetID;
  try {
    if (!userId) userId = shapeUserId((await client.query({ query: USER_ID_QUERY, variables: { login: req.login }, fetchPolicy: 'no-cache' })).data);
    if (!userId) return { rid: req.rid, ok: false, error: 'failed', userId: null };
    const res = await client.query({ query: MESSAGES_QUERY, variables: { channelID: req.channelID, senderID: userId, cursor: req.cursor }, fetchPolicy: 'no-cache' });
    const page = shapeMessages(res.data);
    if (!page) return { rid: req.rid, ok: false, error: 'failed', userId };
    return { rid: req.rid, ok: true, userId, ...page };
  } catch {
    return { rid: req.rid, ok: false, error: 'failed', userId };
  }
}

/** Listens for the content script's requests (Twitch pages only); returns the way to stop. */
export function listen(d: Document): () => void {
  let client: ApolloLike | null = null;
  const on = (e: Event) => {
    const req = readRequest((e as CustomEvent<unknown>).detail);
    if (!req) return;
    client ??= findClient(d, [d.querySelector('[data-a-target="viewer-card"], .viewer-card'), d.querySelector('[data-test-selector="chat-scrollable-area__message-container"]'), d.querySelector('#root > *')]);
    void answer(client, req).then((reply) => d.dispatchEvent(new CustomEvent(MODLOGS_REPLY, { detail: JSON.stringify(reply) })));
  };
  d.addEventListener(MODLOGS_REQUEST, on);
  return () => d.removeEventListener(MODLOGS_REQUEST, on);
}
