/**
 * Puts what was typed (`base` → `mine`) back on top of a text changed elsewhere
 * in the meantime (`base` → `theirs`). What was typed between two saves is one
 * stretch: found again in `theirs`, by what comes before it or after it, it goes
 * back in its place. Otherwise it is added at the end (`clean` false), so
 * nothing typed is lost (a deletion alone is dropped).
 */
export function rebase(base: string, mine: string, theirs: string): { text: string; clean: boolean } {
  if (mine === base) return { text: theirs, clean: true };
  if (theirs === base) return { text: mine, clean: true };
  let p = 0;
  while (p < base.length && p < mine.length && base[p] === mine[p]) p++;
  let s = 0;
  while (s < base.length - p && s < mine.length - p && base[base.length - 1 - s] === mine[mine.length - 1 - s]) s++;
  const before = base.slice(0, p);
  const was = base.slice(p, base.length - s);
  const typed = mine.slice(p, mine.length - s);
  const after = base.slice(base.length - s);
  // Found again by what came before it, or after it, as long as that shows once.
  const head = before + was;
  const at = once(theirs, head);
  if (at !== null) return { text: theirs.slice(0, at) + before + typed + theirs.slice(at + head.length), clean: true };
  const tail = was + after;
  const end = once(theirs, tail);
  if (end !== null) return { text: theirs.slice(0, end) + typed + after + theirs.slice(end + tail.length), clean: true };
  return { text: typed.trim() ? `${theirs.trimEnd()}\n\n${typed.trim()}` : theirs, clean: false };
}

/** Where `part` (not empty) shows in `text`, if it shows exactly once. */
function once(text: string, part: string): number | null {
  if (!part) return null;
  const at = text.indexOf(part);
  return at !== -1 && text.indexOf(part, at + 1) === -1 ? at : null;
}
