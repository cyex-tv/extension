// The welcome page: opens once after install. Welcome, then the roles that fit you, a short step
// per role, a review of what will change, and done; "Skip, use defaults" on every step until the
// end. Nothing reaches the settings until Finish on the review; skipping saves nothing. It never
// touches a Twitch or Kick tab, so chat works whether or not it's ever finished.
import { formatDuration } from '../features/moderation/commands';
import { ext } from '../ext';
import { announceAccess, hasFor, requestFor } from '../permissions';
import { hollowMark } from '../menu/mark';
import { STORAGE_KEY, type Settings, load } from '../settings';
import { showMenu } from '../menu/launcher';
import { PRIVACY } from '../public-links';
import { type Saver, createSaver, patchFrom } from '../ui/saver';
import { ICON, el, icon, toggle, trackInputMethod } from '../ui/dom';
import { useTheme } from '../ui/theme';
import { toast } from '../ui/toast';
import {
  KNOBS,
  ONBOARDING_KEY,
  ONBOARDING_VERSION,
  PRESETS,
  ROLES,
  ROLE_INFO,
  type Role,
  type State,
  type Step,
  apply,
  back,
  canContinue,
  drop,
  initial,
  isRerun,
  isRole,
  next,
  review,
  roleProgress,
  setValue,
  skip,
  steps,
  toggleRole,
  undrop,
} from './model';

const STEP_NAME: Record<Step, string> = { welcome: 'Welcome', roles: 'Roles', viewer: 'Viewer', streamer: 'Streamer', mod: 'Moderator', review: 'Review', done: 'Done' };

/** The settings as the page opened: what the review and the save are measured against. */
let settings: Settings;
let state: State;
let saver: Saver;
let saving = false;

function button(text: string, className: string, onclick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className }, text);
  b.addEventListener('click', onclick);
  return b;
}

async function markDone(): Promise<boolean> {
  try {
    await ext().storage.local.set({ [ONBOARDING_KEY]: { done: true, version: ONBOARDING_VERSION, at: Date.now() } });
    return true;
  } catch {
    return false;
  }
}

async function finish(skipped: boolean) {
  if (saving) return;
  saving = true;
  try {
    const target = skipped ? skip(state) : { ...state, step: 'done' as const };
    if (!target.skipped) {
      const after = apply(settings, target);
      // Only what the choices changed, patched onto the settings stored now: synced settings that
      // arrived (or were changed in the popup) after this page opened are never written over.
      if (after !== settings) {
        const saved = await saver.apply(patchFrom(settings, after));
        // Nothing is marked done, so the page stays on the review and can be tried again (or skipped).
        if (!saved.ok) return toast(`Your choices weren’t saved. ${saved.message}`);
      }
    }
    state = target;
    const remembered = await markDone();
    render();
    if (!remembered) toast('Done, but the browser wouldn’t note that this page is finished. It may open again.');
  } finally {
    saving = false;
  }
}

function go(s: State) {
  state = s;
  render();
}

function strip(): HTMLElement {
  const all = steps(state);
  const at = all.indexOf(state.step);
  const list = el('ol', { className: 'strip' });
  all.forEach((s, i) => {
    const item = el('li', { className: i < at ? 'past' : '' }, el('span', { className: 'num' }, String(i + 1)), el('span', {}, STEP_NAME[s]));
    if (i === at) item.setAttribute('aria-current', 'step');
    list.append(item);
  });
  const nav = el('nav', { className: 'strip-wrap' }, list);
  nav.setAttribute('aria-label', `Step ${at + 1} of ${all.length}`);
  return nav;
}

function head(label: string, title: string, lead: string): HTMLElement[] {
  return [el('p', { className: 'label' }, label), el('h1', { id: 'step-title', tabIndex: -1 }, title), el('p', { className: 'lead' }, lead)];
}

/** Back (except on the first step), "Skip, use defaults", then the step's own button. */
function actions(primary: HTMLButtonElement, extra?: HTMLElement): HTMLElement {
  const bar = el('div', { className: 'actions' });
  if (state.step !== 'welcome') bar.append(button('Back', 'btn quiet', () => go(back(state))));
  bar.append(button(state.saved ? 'Skip' : 'Skip, use defaults', 'btn quiet', () => void finish(true)), el('span', { className: 'grow' }));
  if (extra) bar.append(extra);
  bar.append(primary);
  return bar;
}

function welcomeStep(): HTMLElement[] {
  const mark = el('div', { className: 'hero-mark' }, hollowMark(document, 44));
  const privacy = el('a', { href: PRIVACY, target: '_blank', rel: 'noreferrer' }, 'Privacy policy');
  return [
    mark,
    el('h1', { id: 'step-title', tabIndex: -1 }, 'Welcome to cyex.tv'),
    el('p', { className: 'lead' }, 'See emotes, badges and name paints from cyex.tv, 7TV, BetterTTV and FrankerFaceZ in Twitch and Kick chat.'),
    el('p', { className: 'hint' }, 'Choose the tools you use as a viewer, streamer or moderator. You can change them later in Settings.'),
    el('p', { className: 'hint' }, 'To show emotes, the open channel’s ID is sent to cyex.tv, 7TV, BetterTTV and FrankerFaceZ, and chatters’ IDs to cyex.tv for their badges. No cookies, no chat text. ', privacy),
    actions(button('Get started', 'btn primary', () => go(next(state)))),
  ];
}

function rolesStep(): HTMLElement[] {
  const cont = button('Continue', 'btn primary', () => go(next(state)));
  const note = el('p', { className: 'hint need', id: 'roles-need' }, 'Pick at least one to continue.');
  const sync = () => {
    cont.disabled = !canContinue(state);
    note.hidden = canContinue(state);
  };
  const set = el('fieldset', { className: 'roles' }, el('legend', { className: 'sr' }, 'Your roles'));
  for (const r of ROLES) {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'box', value: r, checked: state.roles.includes(r) });
    const card = el('label', { className: box.checked ? 'role on' : 'role' }, box, el('span', { className: 'text' }, el('span', { className: 'name' }, ROLE_INFO[r].label), el('span', { className: 'hint' }, ROLE_INFO[r].hint)));
    box.addEventListener('change', () => {
      state = toggleRole(state, r);
      card.classList.toggle('on', state.roles.includes(r));
      sync();
      document.querySelector('.strip-wrap')?.replaceWith(strip());
    });
    set.append(card);
  }
  sync();
  return [...head('Your roles', 'How do you use chat?', 'Pick any that fit. Each gets a short step with the switches that matter most for it.'), set, note, actions(cont)];
}

function choice(id: string, value: string): HTMLElement {
  const k = KNOBS[id]!;
  const seg = el('div', { className: 'seg' });
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', k.label);
  for (const [v, text] of k.options!) {
    const b = el('button', { type: 'button', value: v }, text);
    b.setAttribute('aria-pressed', String(v === value));
    b.addEventListener('click', () => {
      state = setValue(state, id, v);
      for (const o of seg.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o.value === v));
    });
    seg.append(b);
  }
  const text = el('span', { className: 'text' }, el('span', { className: 'name' }, k.label));
  if (k.hint) text.append(el('span', { className: 'hint' }, k.hint));
  return el('div', { className: 'row static pick' }, text, seg);
}

/** The timeout lengths the line button and the slider use, as chips (changed in the menu). */
function timeouts(): HTMLElement {
  const chips = el('span', { className: 'chips' }, ...settings.mod.timeouts.map((t) => el('span', { className: 'chip' }, formatDuration(t))));
  const text = el('span', { className: 'text' }, el('span', { className: 'name' }, 'Timeout lengths'), el('span', { className: 'hint' }, 'The first is the line button’s. Change them under Moderation in the menu.'));
  return el('div', { className: 'row static pick' }, text, chips);
}

function roleStep(role: Role): HTMLElement[] {
  const p = roleProgress(state)!;
  const panel = el('div', { className: 'panel' });
  for (const [id] of PRESETS[role]) {
    const k = KNOBS[id]!;
    const v = state.values[id]!;
    if (k.options) panel.append(choice(id, String(v)));
    else {
      const row = toggle(k.label, v === true, (on) => (state = setValue(state, id, on)), k.hint);
      if (k.warn) row.querySelector('.text')!.append(el('span', { className: 'warn' }, k.warn));
      panel.append(row);
    }
    if (id === 'mod.buttons') panel.append(timeouts());
  }
  const fill = el('span');
  fill.style.width = `${(p.at / p.of) * 100}%`;
  const bar = el('div', { className: 'progress' }, fill);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Role steps');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(p.of));
  bar.setAttribute('aria-valuenow', String(p.at));
  return [
    bar,
    ...head(`${p.at} of ${p.of}`, ROLE_INFO[role].label, `${ROLE_INFO[role].hint} ${state.saved ? 'Shown as you have them now' : 'Set to suit you already'}; change anything here.`),
    panel,
    actions(button('Continue', 'btn primary', () => go(next(state)))),
  ];
}

function reviewStep(): HTMLElement[] {
  const groups = review(settings, state);
  const body: HTMLElement[] = [];
  for (const g of groups) {
    body.push(el('h2', { className: 'label' }, ROLE_INFO[g.role].label));
    const panel = el('div', { className: 'panel' });
    if (!g.lines.length) panel.append(el('div', { className: 'row static' }, el('span', { className: 'hint' }, 'Nothing to change: it’s set like this already.')));
    for (const line of g.lines) {
      const remove = el('button', { type: 'button', className: 'icon', title: 'Leave as it is' }, icon(ICON.x));
      remove.setAttribute('aria-label', `Leave ${line.label} as it is`);
      remove.dataset.id = line.id;
      remove.addEventListener('click', () => removeLine(line.id, line.label));
      panel.append(el('div', { className: 'row static' }, el('span', { className: 'text' }, el('span', { className: 'name' }, line.label)), el('span', { className: 'value' }, line.value), remove));
    }
    body.push(panel);
  }
  const any = groups.some((g) => g.lines.length);
  return [
    ...head('Review', 'Check what changes', any ? 'Only these change. Remove a line to leave that one as it is.' : 'Nothing changes: the settings already fit what you picked.'),
    ...body,
    el('p', { className: 'hint later' }, 'Change later in the cyex.tv menu: the button in the top bar.'),
    actions(button('Finish', 'btn primary', () => void finish(false))),
  ];
}

function removeLine(id: string, label: string) {
  const ids = [...document.querySelectorAll<HTMLButtonElement>('.icon[data-id]')].map((b) => b.dataset.id!);
  const i = ids.indexOf(id);
  state = drop(state, id);
  render(false);
  // Focus the next remove button (or the one before, or the title), so the keyboard stays in the list.
  const left = [...document.querySelectorAll<HTMLButtonElement>('.icon[data-id]')];
  (left[i] ?? left[i - 1] ?? document.getElementById('step-title'))?.focus();
  toast(`${label} stays as it is.`, () => {
    state = undrop(state, id);
    render(false);
    [...document.querySelectorAll<HTMLButtonElement>('.icon[data-id]')].find((b) => b.dataset.id === id)?.focus();
  });
}

async function closeTab() {
  try {
    const { getCurrent, remove } = ext().tabs;
    const tab = getCurrent ? await getCurrent.call(ext().tabs) : undefined;
    if (tab?.id !== undefined && remove) return void (await remove.call(ext().tabs, tab.id));
  } catch {
    /* fall back to closing the window */
  }
  window.close();
}

/**
 * Recent history is on by default but needs the browser's permission, which only a click here can
 * ask for. Leaving it is fine: nothing changes, and chat offers it as before.
 */
function historyRow(): HTMLElement[] {
  const now = state.skipped ? settings : apply(settings, state);
  if (!now.history.enabled) return [];
  const allow = button('Allow', 'btn history-allow', () => {
    // No await before the request: browsers only prompt straight from the click.
    void requestFor('history.enabled', now).then((ok) => {
      if (!ok) return toast('The browser didn’t allow it, so nothing changed.');
      granted();
      announceAccess();
    });
  });
  const granted = () => {
    allow.textContent = 'Allowed';
    allow.disabled = true;
  };
  void hasFor('history.enabled', now).then((ok) => ok && granted());
  const hint = `Earlier messages when a Twitch chat opens. If you allow it, the channel’s name goes to recent-messages.zneix.eu, a third-party service${now.history.fromLogs ? ', and to logs.cyex.app' : ''}.`;
  const text = el('span', { className: 'text' }, el('span', { className: 'name' }, 'Recent chat history'), el('span', { className: 'hint' }, hint));
  return [el('div', { className: 'panel' }, el('div', { className: 'row static' }, text, allow))];
}

function doneStep(): HTMLElement[] {
  const menu = button('Open settings', 'btn quiet', () => {
    void showMenu({ opener: menu }).catch(() => toast('Couldn’t open settings. Reload this page and try again.'));
  });
  const link = (text: string, href: string) => el('a', { className: 'btn quiet', href, target: '_blank', rel: 'noreferrer' }, text);
  return [
    el('h1', { id: 'step-title', tabIndex: -1 }, 'You’re set'),
    el('p', { className: 'lead' }, `${!state.skipped ? 'Saved.' : state.saved ? 'Nothing changed.' : 'The defaults are on.'} Reload any Twitch or Kick tab that was already open.`),
    ...historyRow(),
    el('p', { className: 'hint' }, 'Everything else is in the cyex.tv menu: the button in the Twitch or Kick top bar. Run setup again from its Home.'),
    el('div', { className: 'links' }, link('Open Twitch', 'https://www.twitch.tv'), link('Open cyex.tv', 'https://cyex.tv'), menu),
    el('div', { className: 'actions' }, el('span', { className: 'grow' }), button('Done', 'btn primary', () => void closeTab())),
  ];
}

let first = true;
function render(focus = true) {
  const main = document.querySelector('#step')!;
  const s = state.step;
  const parts = s === 'welcome' ? welcomeStep() : s === 'roles' ? rolesStep() : isRole(s) ? roleStep(s) : s === 'review' ? reviewStep() : doneStep();
  main.replaceChildren(strip(), ...parts);
  main.setAttribute('aria-labelledby', 'step-title');
  main.querySelector('[aria-current="step"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  // Move focus to the new step's title (not on first load: the page starts at the top anyway).
  if (!first && focus) document.getElementById('step-title')?.focus();
  first = false;
}

async function main() {
  trackInputMethod(document);
  settings = await load(ext().storage.sync);
  saver = createSaver({ area: ext().storage.sync, initial: settings, show: () => {}, fail: () => {} });
  ext().storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && STORAGE_KEY in changes) saver.stored(changes[STORAGE_KEY]?.newValue);
  });
  useTheme(document, settings.theme, settings.corners);
  const progress = await ext().storage.local.get(ONBOARDING_KEY).catch((): Record<string, unknown> => ({}));
  state = initial(isRerun(progress[ONBOARDING_KEY], settings) ? settings : undefined);
  render();
}

void main();
