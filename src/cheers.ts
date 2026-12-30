// Twitch's cheer codes: a word like "Cheer100" (in any case) in a message sends that many Bits.

/** Twitch's own cheer words. A channel's own are its prefix, then "Cheer": "bobrossCheer100". */
const PREFIXES = [
  'cheer', 'doodlecheer', 'biblethump', 'cheerwhal', 'corgo', 'scoops', 'uni', 'showlove', 'party', 'seemsgood', 'pride', 'kappa',
  'frankerz', 'heyguys', 'dansgame', 'elegiggle', 'trihard', 'kreygasm', '4head', 'swiftrage', 'notlikethis', 'failfish', 'vohiyo',
  'pjsalt', 'mrdestructoid', 'bday', 'ripcheer', 'shamrock', 'bitboss', 'streamlabs', 'muxy', 'holidaycheer', 'goal', 'anon', 'charity',
];

const CHEER = new RegExp(`(?:^(?:${PREFIXES.join('|')})|cheer)(\\d+)$`, 'i');

/** The digits of a word that reads as a cheer, else null. */
export const cheerDigits = (word: string): string | null => CHEER.exec(word)?.[1] ?? null;
