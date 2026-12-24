/**
 * Keeps what is known about chatters within `max`: past it the oldest go, down to nine tenths so it
 * isn't done for every message. Those in `keep` (asked for only then) stay. Returns who went.
 */
export function trimChatters(maps: readonly Map<string, unknown>[], max: number, keep: () => ReadonlySet<string>): string[] {
  if (maps.every((m) => m.size <= max)) return [];
  const stay = keep();
  const gone: string[] = [];
  for (const m of maps) {
    if (m.size <= max) continue;
    for (const id of m.keys()) {
      if (m.size <= max * 0.9) break;
      if (stay.has(id)) continue;
      m.delete(id);
      gone.push(id);
    }
  }
  return gone;
}
