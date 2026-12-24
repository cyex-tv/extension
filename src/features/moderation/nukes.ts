// Running /nuke (nuke.ts reads what was typed): the card that asks first, the commands and how they
// are getting on, watching for new matches, and undo.
import type { Matcher } from '../highlights/match';
import { type ModAction, command, describeWhom, formatDuration, supports } from './commands';
import type { Mod } from './mod';
import { type NukeCommand, type Seen, type SeenLog, nukeMatcher, nukeTargets, parseNuke } from './nuke';
import type { CommandQueue, Progress } from './queue';
import { boxText, setBox } from './send';

/** `noteLines` notes on a person's lines what was done to them. */
export function nukes(mod: Mod, queue: CommandQueue, seen: SeenLog, noteLines: (login: string, text: string) => void) {
  const { ctx, m, panels, toast, protectedLogin } = mod;
  const { button, div } = panels;
  const { platform } = ctx.site;
  let lastNuke: { logins: string[]; action: 'delete' | 'timeout' | 'ban' } | null = null;
  /** The nuke that keeps watching: what was sent `from` then on. */
  let live: { match: Matcher; from: number; until: number; hit: Set<string>; action: ModAction['kind']; seconds: number; group: string } | null = null;

  /** Takes an Enter on a typed /nuke. */
  function onEnter(e: KeyboardEvent) {
    if (!mod.active() || !m.nuke) return;
    const box = ctx.site.chatInput(ctx.doc);
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return;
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
    if (c.action === 'delete' && !supports(platform, 'delete')) return toast('Deleting messages isn’t possible here; use timeout or ban.');
    const match = nukeMatcher(c);
    if (!match) return toast('That pattern can’t be used.');
    const now = ctx.now();
    const targets = nukeTargets(seen.since(now - c.lookback * 1000), match, (s: Seen) => !!s.backlog || protectedLogin(s.login, s.badges));
    if (!targets.length && !c.ahead) return toast(`Nobody said that in the last ${formatDuration(c.lookback)}.`);

    const what = c.action === 'ban' ? 'Ban' : c.action === 'delete' ? 'Delete the messages of' : `Timeout ${formatDuration(c.seconds)} for`;
    const card = div('');
    card.dataset.kind = 'nuke';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', 'Confirm nuke');
    const title = div('cyextv-mp-title', 'Nuke');
    const chip = ctx.doc.createElement('span');
    chip.className = 'cyextv-mp-chip';
    chip.textContent = 'Powerful';
    title.append(chip);
    const people = targets.length === 1 ? '1 person' : `${targets.length} people`;
    const ahead = c.ahead ? `, and anyone who says it in the next ${formatDuration(c.ahead)}` : '';
    const summary = div('', targets.length
      ? `${what} ${people} who said “${c.pattern}” in the last ${formatDuration(c.lookback)}${ahead}.`
      : `Nobody said “${c.pattern}” in the last ${formatDuration(c.lookback)}. ${what} anyone who says it in the next ${formatDuration(c.ahead)}.`);
    const names = div('cyextv-mp-names', targets.slice(0, 12).map((t) => t.login).join(', ') + (targets.length > 12 ? ` and ${targets.length - 12} more` : ''));
    const hint = div('cyextv-mp-hint', 'Never the broadcaster, mods or you. Sent a few a second; /nuke undo takes it back.');
    const row = div('cyextv-mp-row');
    const go = button(!targets.length ? 'Start' : c.action === 'ban' ? `Ban ${targets.length}` : c.action === 'delete' ? 'Delete' : `Time out ${targets.length}`, () => confirmNuke(c, match, targets.map((t) => t.login), targets.flatMap((t) => t.ids)), 'cyextv-mp-danger');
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

  /** Queues a nuke's (or its undo's) commands; `done` for each person, whether theirs went. False when there are none. */
  function sendGroup(group: string, actions: ModAction[], done: (login: string, ok: boolean) => void): boolean {
    const jobs = actions.flatMap((a) => {
      const text = command(platform, a);
      return text ? [{ a, text }] : [];
    });
    queue.push(jobs.map((j) => j.text), group, (ok, i) => {
      const { a } = jobs[i]!;
      if (!ok) mod.dropped(describeWhom(a));
      if ('login' in a) done(a.login, ok);
    });
    return jobs.length > 0;
  }

  /** What a nuke does to people: a line's note only once it went; who wasn't reached is not undone, and may be hit again. */
  function sendNuke(group: string, record: typeof lastNuke, actions: ModAction[], seconds: number): boolean {
    return sendGroup(group, actions, (login, ok) => {
      if (ok) return noteLines(login, record?.action === 'ban' ? 'banned' : `timed out ${formatDuration(seconds)}`);
      if (record) record.logins = record.logins.filter((l) => l !== login);
      if (live?.group === group) live.hit.delete(login);
    });
  }

  function progressCard(group: string, label: string) {
    const card = div('');
    card.dataset.kind = 'progress';
    card.setAttribute('role', 'status');
    const text = div('', `${label}: starting`);
    const bar = div('cyextv-mp-bar');
    const fill = ctx.doc.createElement('span');
    fill.style.width = '0%';
    bar.append(fill);
    const row = div('cyextv-mp-row');
    const stop = button('Stop', () => {
      queue.cancel(group);
      live = null;
      panels.close();
      toast(`${label} stopped.`);
    });
    row.append(stop);
    card.append(text, bar, row);
    panels.open(card, ctx.site.chatInput(ctx.doc));
    return { card, text, fill };
  }

  let progressView: { group: string; label: string; card: HTMLElement; text: HTMLElement; fill: HTMLElement } | null = null;

  function onProgress(p: Progress) {
    if (!progressView || progressView.group !== p.group || !progressView.card.isConnected) return;
    const sent = p.done + p.failed;
    progressView.text.textContent = `${progressView.label}: ${sent} of ${p.total} sent${p.failed ? ` (${p.failed} failed)` : ''}`;
    progressView.fill.style.width = `${p.total ? Math.round((sent / p.total) * 100) : 100}%`;
    if (p.waiting === 0 && !(live && live.group === p.group)) {
      const done = progressView;
      setTimeout(() => {
        if (panels.current() === done.card) panels.close();
      }, 2500);
    }
  }

  let nukeCount = 0;
  function confirmNuke(c: Extract<NukeCommand, { kind: 'nuke' }>, match: Matcher, logins: string[], ids: string[]) {
    panels.close();
    const group = `nuke-${++nukeCount}`;
    const record = (lastNuke = { logins: [...logins], action: c.action });
    const label = 'Nuke';
    const view = progressCard(group, label);
    progressView = { group, label, ...view };
    if (c.ahead) {
      live = { match, from: ctx.now(), until: ctx.now() + c.ahead * 1000, hit: new Set(logins), action: c.action, seconds: c.seconds, group };
      setTimeout(() => {
        if (live?.group !== group) return;
        live = null;
        if (progressView?.group === group && !queue.waiting) onProgress({ group, done: 0, failed: 0, total: 0, waiting: 0 });
      }, c.ahead * 1000 + 50);
    }
    if (!sendNuke(group, record, nukeActions(c.action, logins, ids, c.seconds), c.seconds)) onProgress({ group, done: 0, failed: 0, total: 0, waiting: 0 });
  }

  function undoNuke() {
    if (!lastNuke) return toast('No nuke to undo in this chat.');
    if (lastNuke.action === 'delete') return toast('Deleted messages can’t be brought back.');
    const n = lastNuke;
    lastNuke = null;
    live = null;
    const actions = n.logins.map((login): ModAction => (n.action === 'ban' ? { kind: 'unban', login } : { kind: 'untimeout', login }));
    if (!actions.some((a) => command(platform, a))) return toast('Nothing to undo.');
    const group = `undo-${++nukeCount}`;
    const view = progressCard(group, 'Undo nuke');
    progressView = { group, label: 'Undo nuke', ...view };
    sendGroup(group, actions, (login, ok) => {
      if (ok) noteLines(login, n.action === 'ban' ? 'unbanned' : 'timeout removed');
    });
  }

  /** While a nuke keeps watching: new matches go into the same group. */
  function judge(s: Seen, sent: number | undefined) {
    if (!live) return;
    if (ctx.now() > live.until) {
      const g = live.group;
      live = null;
      if (progressView?.group === g && !queue.waiting) onProgress({ group: g, done: 0, failed: 0, total: 0, waiting: 0 });
      return;
    }
    // Not news, or written before the nuke was confirmed (the site's times are whole seconds).
    if (s.backlog || s.at < live.from || (sent !== undefined && sent < Math.floor(live.from / 1000) * 1000)) return;
    if (protectedLogin(s.login, s.badges) || live.match.ranges(s.text).length === 0) return;
    if (live.action === 'delete') {
      if (s.id) sendNuke(live.group, lastNuke, nukeActions('delete', [], [s.id], 0), 0);
      return;
    }
    if (live.hit.has(s.login)) return;
    live.hit.add(s.login);
    lastNuke?.logins.push(s.login);
    sendNuke(live.group, lastNuke, nukeActions(live.action, [s.login], [], live.seconds), live.seconds);
  }

  return {
    onEnter,
    onProgress,
    judge,
    /** Stops watching. */
    end() {
      live = null;
    },
    /** Another chat: nothing to undo there. */
    forget() {
      live = null;
      lastNuke = null;
    },
  };
}
