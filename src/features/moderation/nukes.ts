// Running /nuke (nuke.ts reads what was typed): the card that asks first, the commands and how they
// are getting on, watching for new matches, and undo.
import type { Matcher } from '../highlights/match';
import { count } from '../people/card-data';
import { type ModAction, command, formatDuration, supports, timeoutLength } from './commands';
import type { Mod } from './mod';
import { type NukeCommand, type Seen, type SeenLog, nukeMatcher, nukeTargets, parseNuke } from './nuke';
import type { CommandQueue, Progress } from './queue';
import { boxText, setBox } from './send';

/** `noteLines` notes on a person's lines what was done to them. */
export function nukes(mod: Mod, queue: CommandQueue, seen: SeenLog, noteLines: (login: string, text: string) => void) {
  const { ctx, m, panels, toast, protectedLogin } = mod;
  const { button, div } = panels;
  const { platform } = ctx.site;
  type Record = { logins: string[]; action: 'delete' | 'timeout' | 'ban'; group: string };
  let lastNuke: Record | null = null;
  /** The nuke that keeps watching: what was sent `from` then on. */
  let live: { match: Matcher; from: number; until: number; hit: Set<string>; seconds: number; group: string; record: Record } | null = null;

  /** Takes an Enter on a typed /nuke. */
  function onEnter(e: KeyboardEvent) {
    const box = ctx.site.chatInput(ctx.doc);
    if (box && e.target instanceof Node && box.contains(e.target)) onSend(e, box);
  }

  /** What is in the box is about to be sent (`e`: Enter, or a click on Send): a /nuke is ours. */
  function onSend(e: Event, box: HTMLElement) {
    if (!mod.active() || !m.nuke) return;
    const text = boxText(box).trim();
    if (!/^\/nuke(?:\s|$)/i.test(text)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setBox(ctx.doc, box, '');
    nuke(parseNuke(text, m));
  }

  function nuke(c: NukeCommand | null) {
    if (!c) return;
    if (c.kind === 'error') return toast(c.message);
    if (c.kind === 'undo') return undoNuke();
    c = { ...c, seconds: timeoutLength(platform, c.seconds) };
    if (c.action === 'delete' && !supports(platform, 'delete')) return toast('Deleting messages isn’t possible here; use timeout or ban.');
    const match = nukeMatcher(c);
    if (!match) return toast('That pattern can’t be used.');
    const now = ctx.now();
    const targets = nukeTargets(seen.since(now - c.lookback * 1000), match, (s: Seen) => !!s.backlog || protectedLogin(s.login, s.badges));
    if (!targets.length && !c.ahead) return toast(`Nobody said that in the last ${formatDuration(c.lookback)}.`);

    const what = c.action === 'ban' ? 'Ban' : c.action === 'delete' ? 'Delete the messages of' : `Time out ${formatDuration(c.seconds)}:`;
    const card = div('');
    card.dataset.kind = 'nuke';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', 'Confirm nuke');
    const title = div('cyextv-mp-title', 'Nuke');
    const chip = ctx.doc.createElement('span');
    chip.className = 'cyextv-mp-chip';
    chip.textContent = 'Powerful';
    title.append(chip);
    const people = targets.length === 1 ? '1 person' : `${count(targets.length)} people`;
    const ahead = c.ahead ? `, and anyone who says it in the next ${formatDuration(c.ahead)}` : '';
    const summary = div('', targets.length
      ? `${what} ${people} who said “${c.pattern}” in the last ${formatDuration(c.lookback)}${ahead}.`
      : `Nobody said “${c.pattern}” in the last ${formatDuration(c.lookback)}. ${what} anyone who says it in the next ${formatDuration(c.ahead)}.`);
    const names = div('cyextv-mp-names', targets.slice(0, 12).map((t) => t.login).join(', ') + (targets.length > 12 ? ` and ${count(targets.length - 12)} more` : ''));
    const hint = div('cyextv-mp-hint', 'Never the broadcaster, mods or you. Sent a few a second; /nuke undo takes it back.');
    const row = div('cyextv-mp-row');
    const go = button(!targets.length ? 'Start' : c.action === 'ban' ? `Ban ${count(targets.length)}` : c.action === 'delete' ? 'Delete' : `Time out ${count(targets.length)}`, () => confirmNuke(c, match, targets.map((t) => t.login), targets.flatMap((t) => t.ids)), 'cyextv-mp-danger');
    const cancel = button('Cancel', () => panels.close(true));
    row.append(go, cancel);
    card.append(title, summary);
    if (targets.length) card.append(names);
    card.append(hint, row);
    panels.open(card, ctx.site.chatInput(ctx.doc));
    // Cancel has focus: Enter right after typing /nuke never confirms by accident.
    cancel.focus();
  }

  function nukeActions(action: ModAction['kind'], logins: string[], ids: string[], seconds: number): ModAction[] {
    if (action === 'delete') return ids.map((id) => ({ kind: 'delete', id }));
    return logins.map((login) => (action === 'ban' ? { kind: 'ban', login, reason: 'nuked' } : { kind: 'timeout', login, seconds, reason: 'nuked' }));
  }

  /** What a nuke does to people: a line's note only once it went; who wasn't reached is not undone, and may be hit again. */
  function sendNuke(group: string, record: Record, actions: ModAction[], seconds: number): boolean {
    return mod.send(actions, group, (a, ok) => {
      if (!('login' in a)) return;
      if (ok) return noteLines(a.login, a.kind === 'ban' ? 'banned' : `timed out ${formatDuration(seconds)}`);
      record.logins = record.logins.filter((l) => l !== a.login);
      if (live?.group === group) live.hit.delete(a.login);
    });
  }

  // How each one is getting on: its card, with the only Stop there is, stays until it is through.
  type View = { group: string; card: HTMLElement; show: (p: Progress) => void; at: Progress | null };
  const views = new Map<string, View>();
  let made = 0;
  const NONE = { done: 0, failed: 0, total: 0, waiting: 0 };

  const busy = (v: View) => views.has(v.group) && (!!v.at?.waiting || live?.group === v.group);

  function openView(v: View) {
    panels.open(v.card, ctx.site.chatInput(ctx.doc), undefined, () => busy(v));
  }
  // Another card had its place.
  panels.whenFree(() => {
    const v = [...views.values()].reverse().find(busy);
    if (v) openView(v);
  });

  function progressCard(group: string, label: string) {
    const card = div('');
    card.dataset.kind = 'progress';
    card.setAttribute('role', 'status');
    const text = div('cyextv-mp-sent', `${label}: starting`);
    const bar = div('cyextv-mp-bar');
    const fill = ctx.doc.createElement('span');
    fill.style.width = '0%';
    bar.append(fill);
    const row = div('cyextv-mp-row');
    const stop = button('Stop', () => {
      views.delete(group);
      if (live?.group === group) live = null;
      queue.cancel(group);
      if (panels.current() === card) panels.close();
      toast(`${label} stopped.`);
    });
    row.append(stop);
    card.append(text, bar, row);
    const show = (p: Progress) => {
      const through = p.done + p.failed;
      text.textContent = `${label}: ${count(p.done)} of ${count(p.total)} sent${p.failed ? ` (${count(p.failed)} failed)` : ''}`;
      fill.style.width = `${p.total ? Math.round((through / p.total) * 100) : 100}%`;
    };
    const v: View = { group, card, show, at: null };
    views.set(group, v);
    openView(v);
  }

  function onProgress(p: Progress) {
    const v = views.get(p.group);
    if (!v) return;
    v.at = p;
    v.show(p);
    endView(p.group);
  }

  /** Closes a card a moment after its last command went and nothing is watched for any more. */
  function endView(group: string) {
    const v = views.get(group);
    if (!v || busy(v)) return;
    if (!v.at) v.show({ group, ...NONE });
    setTimeout(() => {
      if (busy(v)) return;
      views.delete(group);
      if (panels.current() === v.card) panels.close();
    }, 2500);
  }

  function confirmNuke(c: Extract<NukeCommand, { kind: 'nuke' }>, match: Matcher, logins: string[], ids: string[]) {
    const group = `nuke-${++made}`;
    const record = (lastNuke = { logins: [...logins], action: c.action, group });
    if (c.ahead) {
      live = { match, from: ctx.now(), until: ctx.now() + c.ahead * 1000, hit: new Set(logins), seconds: c.seconds, group, record };
      setTimeout(() => endWatch(group), c.ahead * 1000 + 50);
    }
    progressCard(group, 'Nuke');
    if (!sendNuke(group, record, nukeActions(c.action, logins, ids, c.seconds), c.seconds)) endView(group);
  }

  function endWatch(group: string) {
    if (live?.group !== group) return;
    live = null;
    endView(group);
  }

  /** Takes a nuke back from the people it reached; one still running stops first. */
  function undoNuke() {
    if (!lastNuke) return toast('No nuke to undo in this chat.');
    if (lastNuke.action === 'delete') return toast('Deleted messages can’t be brought back.');
    const n = lastNuke;
    if (live?.group === n.group) live = null;
    // One from before that still watches is the next to undo.
    lastNuke = live?.record ?? null;
    queue.cancel(n.group);
    // The one being typed now may still reach its person.
    queue.settled(() => {
      endView(n.group);
      const actions = n.logins.map((login): ModAction => (n.action === 'ban' ? { kind: 'unban', login } : { kind: 'untimeout', login }));
      if (!actions.some((a) => command(platform, a))) return toast('Nothing to undo.');
      const group = `undo-${++made}`;
      progressCard(group, 'Undo nuke');
      mod.send(actions, group, (a, ok) => {
        if (ok && 'login' in a) noteLines(a.login, n.action === 'ban' ? 'unbanned' : 'timeout removed');
      });
    });
  }

  /** While a nuke keeps watching: new matches go into the same group. */
  function judge(s: Seen, sent: number | undefined) {
    if (!live) return;
    if (ctx.now() > live.until) return endWatch(live.group);
    // Not news, or written before the nuke was confirmed (the site's times are whole seconds).
    if (s.backlog || s.at < live.from || (sent !== undefined && sent < Math.floor(live.from / 1000) * 1000)) return;
    if (protectedLogin(s.login, s.badges) || !live.match.has(s.text)) return;
    // Its own record: another nuke may have been the last one since.
    const { record, group, seconds } = live;
    if (record.action === 'delete') {
      if (s.id) sendNuke(group, record, nukeActions('delete', [], [s.id], 0), 0);
      return;
    }
    if (live.hit.has(s.login)) return;
    live.hit.add(s.login);
    record.logins.push(s.login);
    sendNuke(group, record, nukeActions(record.action, [s.login], [], seconds), seconds);
  }

  return {
    onEnter,
    onSend,
    onProgress,
    judge,
    /** Stops watching, and has nothing running any more. */
    end() {
      live = null;
      views.clear();
    },
    /** Another chat: nothing to undo there. */
    forget() {
      live = null;
      views.clear();
      lastNuke = null;
    },
  };
}
