// Emote modifiers (cyex.tv's contract): `Name+w`, `Name+f+rb`. A word is a modified emote only
// when the part before the first "+" is an emote shown in the chat and every code is known;
// anything else stays plain text. At most MAX_CODES codes a word, MAX_MODIFIED modified emotes a
// message. The table is also served by the API (`emoteModifiers`); this copy is the fallback.

export type ModifierCode = 'w' | 't' | 'f' | 'fv' | 'sm' | 'g' | 'o' | 's' | 'sh' | 'rb';
export type Modifier = { code: ModifierCode; name: string; moving: boolean };

/** The channel's setting: every modifier, only the ones that stand still, or none. */
export type ModifierMode = 'all' | 'still' | 'off';

export const MODIFIERS: readonly Modifier[] = [
  { code: 'w', name: 'Wide', moving: false },
  { code: 't', name: 'Tall', moving: false },
  { code: 'f', name: 'Flip', moving: false },
  { code: 'fv', name: 'Flip vertically', moving: false },
  { code: 'sm', name: 'Small', moving: false },
  { code: 'g', name: 'Ghost', moving: false },
  { code: 'o', name: 'Over', moving: false },
  { code: 's', name: 'Spin', moving: true },
  { code: 'sh', name: 'Shake', moving: true },
  { code: 'rb', name: 'Rainbow', moving: true },
];

export const MAX_CODES = 3;
export const MAX_MODIFIED = 8;

const BY_CODE = new Map<string, Modifier>(MODIFIERS.map((m) => [m.code, m]));

/** Reads a channel's modifier setting; anything unknown means `all`. */
export function modeOf(v: unknown): ModifierMode {
  return v === 'still' || v === 'off' ? v : 'all';
}

/** `word` as a base name and its distinct codes, or null when it isn't one (no codes unknown, at most 3). */
export function parseModifiers(word: string): { base: string; codes: ModifierCode[] } | null {
  const parts = word.split('+');
  if (parts.length < 2 || parts.length > MAX_CODES + 1 || !parts[0]) return null;
  const codes: ModifierCode[] = [];
  for (const c of parts.slice(1)) {
    const m = BY_CODE.get(c);
    if (!m) return null;
    if (!codes.includes(m.code)) codes.push(m.code);
  }
  return { base: parts[0], codes };
}

/**
 * The codes `mode` lets through (moving ones are left off under "still"). One that spins isn't
 * widened: it would sweep over other people's lines.
 */
export function allowed(codes: ModifierCode[], mode: ModifierMode): ModifierCode[] {
  if (mode === 'off') return [];
  const kept = mode === 'still' ? codes.filter((c) => !BY_CODE.get(c)!.moving) : codes;
  return kept.includes('s') ? kept.filter((c) => c !== 'w') : kept;
}

/** The names of `codes` for a tooltip: "Wide, Flip". */
export function namesOf(codes: readonly string[]): string {
  return codes.map((c) => BY_CODE.get(c)?.name ?? c).join(', ');
}

/** How many modified emotes a message may still hold; shared by the pieces of one message. */
export type Budget = { left: number };
export const newBudget = (): Budget => ({ left: MAX_MODIFIED });

/**
 * What typing `word` could be completed to: when it is a known emote (`known`) followed by valid
 * codes and a "+" and the start of another code, the full words that complete it.
 */
export function completions(word: string, known: (name: string) => boolean): { word: string; code: ModifierCode; name: string }[] {
  const at = word.lastIndexOf('+');
  if (at < 1) return [];
  const head = word.slice(0, at);
  const partial = word.slice(at + 1);
  const parts = head.split('+');
  const used = parts.slice(1);
  if (used.length >= MAX_CODES || !known(parts[0]!) || used.some((c) => !BY_CODE.has(c))) return [];
  return MODIFIERS.filter((m) => m.code.startsWith(partial) && !used.includes(m.code)).map((m) => ({ word: `${head}+${m.code}`, code: m.code, name: m.name }));
}
