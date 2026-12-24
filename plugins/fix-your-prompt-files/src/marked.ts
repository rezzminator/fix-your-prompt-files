import type { Row, Span } from './node';
import { drawable, widthOf, wrap } from './text';

// A change marked like an editor's pen: the words that stay, the words that go, the words that come. Hand-written: the
// plugin ships no dependencies.

export type ChangePart = { kind: 'keep' | 'drop' | 'add'; text: string };

/** White space, a sentence mark at a word's end, or a word: every character is in exactly one. */
const TOKEN = /\s+|[.,;:!?]+(?=\s|$)|\S+?(?=[.,;:!?]*(?:\s|$))/g;
/** Under this share of the longer text's words the two stand as separate blocks. */
const SHARED_LEAST = 0.35;
/** Past this many token pairs no comparison is made. */
const PAIRS_MOST = 4_000_000;

const tokensOf = (text: string): string[] => text.match(TOKEN) ?? [];
const wordCount = (tokens: readonly string[]): number => tokens.filter((token) => /[\p{L}\p{N}]/u.test(token)).length;

type Step = { keep: string } | { drop: string; add: string };

/** The longest run of tokens both texts hold, words weighing more than the space between them. */
function stepsOf(a: readonly string[], b: readonly string[]): Step[] {
  if (a.length * b.length > PAIRS_MOST) return [{ drop: a.join(''), add: b.join('') }];
  const weight = (token: string): number => (/^\s/.test(token) ? 1 : 10);
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) best[i]![j] = a[i] === b[j] ? best[i + 1]![j + 1]! + weight(a[i]!) : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  }
  const steps: Step[] = [];
  const change = (drop: string, add: string) => {
    const last = steps.at(-1);
    if (last !== undefined && 'drop' in last) { last.drop += drop; last.add += add; } else steps.push({ drop, add });
  };
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      const last = steps.at(-1);
      if (last !== undefined && 'keep' in last) last.keep += a[i]!; else steps.push({ keep: a[i]! });
      i += 1; j += 1;
    } else if (j >= b.length || (i < a.length && best[i + 1]![j]! >= best[i]![j + 1]!)) { change(a[i]!, ''); i += 1; } else { change('', b[j]!); j += 1; }
  }
  return steps;
}

/** Two changes with one word or none between them are one change, so the marks never go word on, word off. */
function joined(steps: readonly Step[]): Step[] {
  const out: Step[] = [];
  for (const step of steps) {
    const kept = out.at(-1), before = out.at(-2);
    if ('drop' in step && kept !== undefined && 'keep' in kept && before !== undefined && 'drop' in before && wordCount(tokensOf(kept.keep)) <= 1) {
      out.pop();
      before.drop += kept.keep + step.drop;
      before.add += kept.keep + step.add;
    } else out.push({ ...step });
  }
  return out;
}

/** `keep` and `drop` in order give `old`, `keep` and `add` give `next`. */
export function changeParts(old: string, next: string): ChangePart[] {
  return joined(stepsOf(tokensOf(old), tokensOf(next))).flatMap((step): ChangePart[] => ('keep' in step ? [{ kind: 'keep', text: step.keep }]
    : [{ kind: 'drop' as const, text: step.drop }, { kind: 'add' as const, text: step.add }].filter((part) => part.text !== '')));
}

/** Whether the two read as one marked sentence: no line break, and enough words shared. */
function isMarked(old: string, next: string): boolean {
  if (old.includes('\n') || next.includes('\n') || next.trim() === '') return false;
  const a = tokensOf(old), b = tokensOf(next);
  const shared = wordCount(stepsOf(a, b).flatMap((step) => ('keep' in step ? tokensOf(step.keep) : [])));
  return shared >= SHARED_LEAST * Math.max(1, wordCount(a), wordCount(b));
}

const LOOKS: Record<ChangePart['kind'], Omit<Span, 'text'>> = { keep: { isDim: true }, drop: { color: 'error', isStruck: true }, add: { color: 'success', isBold: true } };

/** Styled text broken into rows of at most `width` cells, at spaces where it can, whatever the styles inside a word. */
export function wrapSpans(spans: readonly Span[], width: number): Span[][] {
  const room = Math.max(1, width), words: { isSpace: boolean; pieces: Span[] }[] = [];
  for (const span of spans) {
    for (const text of span.text.match(/\s+|\S+/g) ?? []) {
      const isSpace = /^\s/.test(text), last = words.at(-1);
      if (last !== undefined && last.isSpace === isSpace) last.pieces.push({ ...span, text });
      else words.push({ isSpace, pieces: [{ ...span, text }] });
    }
  }
  const rows: Span[][] = [[]];
  let used = 0, gap: Span[] = [];
  const widthIn = (pieces: readonly Span[]) => pieces.reduce((sum, piece) => sum + widthOf(piece.text), 0);
  const put = (piece: Span) => { rows.at(-1)!.push(piece); used += widthOf(piece.text); };
  const turn = () => { rows.push([]); used = 0; };
  for (const word of words) {
    if (word.isSpace) { gap = word.pieces; continue; }
    const cells = widthIn(word.pieces);
    if (used > 0 && used + widthIn(gap) + cells > room) turn();
    else if (used > 0) gap.forEach(put);
    gap = [];
    if (used + cells <= room) { word.pieces.forEach(put); continue; }
    for (const piece of word.pieces) {
      for (const ch of piece.text) {
        if (used + widthOf(ch) > room) turn();
        const last = rows.at(-1)!.at(-1);
        if (last !== undefined && last.color === piece.color && last.isDim === piece.isDim) { last.text += ch; used += widthOf(ch); }
        else put({ ...piece, text: ch });
      }
    }
  }
  return rows;
}

/** A change as rows: one marked sentence; where little is shared, a line breaks or all goes, what goes over what comes. */
export function changeRows(change: { old: string; new: string }, width: number): Row[] {
  const old = drawable(change.old), next = drawable(change.new);
  if (isMarked(old, next)) {
    const parts = changeParts(old, next);
    return wrapSpans(parts.flatMap((part, i): Span[] => {
      const span = { ...LOOKS[part.kind], text: part.text }, before = parts[i - 1];
      // Words that come right after words that go would read as one word.
      return part.kind === 'add' && before?.kind === 'drop' && !/\s$/.test(before.text) && !/^\s/.test(part.text) ? [{ text: ' ' }, span] : [span];
    }), width);
  }
  const block = (mark: string, text: string, look: Omit<Span, 'text'>): Row[] => wrap(text, width - 2).map((line, i) => [{ text: i === 0 ? `${mark} ` : '  ', ...(look.color === undefined ? {} : { color: look.color }) }, { ...look, text: line }]);
  return [...block('-', old, LOOKS.drop), ...(next.trim() === '' ? [[{ text: '+ (nothing: the words go)', isDim: true }]] : block('+', next, LOOKS.add))];
}
