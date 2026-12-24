// Text measured in terminal cells. Hand-written: the hooks sandbox has no npm packages, and the layout needs exact row counts.

const MARK = /^\p{M}$|^[\u200b-\u200d\u2060\ufe00-\ufe0f]$/u;
const WIDE = /^[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]$|^\p{Emoji_Presentation}$/u;
/** Characters that move, hide or reorder what is shown around them: controls but tab and newline, format characters (the
 * tag block whole), line and paragraph separators. A joiner between two emoji makes one picture of them and is none. */
const UNSEEN = /(?!(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic}))(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u{e0000}-\u{e007f}]/gu;

const cellsOf = (ch: string): number => (MARK.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1);

export function widthOf(text: string): number {
  let width = 0;
  for (const ch of text) width += cellsOf(ch);
  return width;
}

/** The characters of `text` that would not show as themselves. */
export const unseenOf = (text: string): string[] => text.replaceAll('\r\n', '\n').match(UNSEEN) ?? [];

/** Text safe to draw: hidden characters become a visible mark, a tab two spaces. */
export const drawable = (text: string): string => text.replaceAll('\r\n', '\n').replaceAll('\t', '  ').replace(UNSEEN, '\ufffd');

/** One line of prose: every run of white space a single space. */
export const oneLine = (text: string): string => drawable(text).replace(/\s+/g, ' ').trim();

/** `text` in at most `width` cells, its end cut with an ellipsis. */
export function cutEnd(text: string, width: number): string {
  if (widthOf(text) <= width) return text;
  if (width < 1) return '';
  let out = '', used = 0;
  for (const ch of text) {
    const cells = cellsOf(ch);
    if (used + cells > width - 1) break;
    out += ch;
    used += cells;
  }
  return `${out.trimEnd()}…`;
}

/** `text` in at most `width` cells, its end cut at a word where one can be, with an ellipsis. */
export function cutWords(text: string, width: number): string {
  if (widthOf(text) <= width) return text;
  const head = cutEnd(text, width).slice(0, -1), at = head.lastIndexOf(' ');
  return head === '' ? cutEnd(text, width) : `${(/\s/.test(text[head.length] ?? '') || at < 1 ? head : head.slice(0, at)).trimEnd()}…`;
}

/** A path in at most `width` cells, its start cut: the file name is what tells it apart. */
export function cutStart(text: string, width: number): string {
  if (widthOf(text) <= width) return text;
  if (width < 1) return '';
  const chars = [...text];
  let out = '', used = 0;
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const cells = cellsOf(chars[i]!);
    if (used + cells > width - 1) break;
    out = chars[i]! + out;
    used += cells;
  }
  // A folder cut in two goes whole where one is left after it; folders already whole all stay.
  const isWhole = text[text.length - out.length - 1] === '/', slash = out.indexOf('/');
  return `…${!isWhole && slash > 0 ? out.slice(slash) : out}`;
}

/** `text` broken into rows of at most `width` cells, at spaces where it can; each line of `text` starts a row. */
export function wrap(text: string, width: number): string[] {
  const room = Math.max(1, width), rows: string[] = [];
  for (const line of drawable(text).split('\n')) {
    let row = '', used = 0;
    for (const word of line.match(/\s+|\S+/g) ?? []) {
      const cells = widthOf(word);
      if (used + cells <= room) { row += word; used += cells; continue; }
      if (/^\s/.test(word)) { rows.push(row); row = ''; used = 0; continue; }
      if (row.trim() !== '') { rows.push(row.trimEnd()); row = ''; used = 0; }
      for (const ch of word) {
        const one = cellsOf(ch);
        if (used + one > room) { rows.push(row); row = ''; used = 0; }
        row += ch;
        used += one;
      }
    }
    rows.push(row.trimEnd());
  }
  return rows;
}

/** `rows` cut to `most`, one at least, the last one kept ending in an ellipsis when rows were lost. */
export function cutRows(rows: readonly string[], most: number, width: number): string[] {
  if (rows.length <= most) return [...rows];
  const kept = rows.slice(0, Math.max(1, most)), last = kept.length - 1;
  kept[last] = cutWords(`${kept[last]!}…`, width).replace(/……$/, '…');
  return kept;
}

/** How long ago, short: `now`, `5m`, `3h`, `2d`. */
export function ageText(then: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}
