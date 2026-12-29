// Twitch's cheer codes: a word like "Cheer100" (in any case) in a message sends that many Bits.

/** Twitch's own cheer words; a channel's own cheermotes start with its login. */
const PREFIXES = [
  'cheer', 'doodlecheer', 'biblethump', 'cheerwhal', 'corgo', 'scoops', 'uni', 'showlove', 'party', 'seemsgood', 'pride', 'kappa',
  'frankerz', 'heyguys', 'dansgame', 'elegiggle', 'trihard', 'kreygasm', '4head', 'swiftrage', 'notlikethis', 'failfish', 'vohiyo',
  'pjsalt', 'mrdestructoid', 'bday', 'ripcheer', 'shamrock', 'bitboss', 'streamlabs', 'muxy', 'holidaycheer', 'goal', 'anon', 'charity',
];

/** The digits of a word that reads as a cheer (with one of Twitch's prefixes, or `channel`'s login), else null. */
export function cheerDigits(word: string, channel: string | null = null): string | null {
  const m = /^([a-z0-9]+?)(\d+)$/i.exec(word);
  const prefix = m?.[1]!.toLowerCase();
  return prefix && (PREFIXES.includes(prefix) || prefix === channel?.toLowerCase()) ? m![2]! : null;
}
