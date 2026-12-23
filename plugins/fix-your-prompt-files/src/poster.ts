import type { PromptCheck, PromptEntry } from '../contract';
import { COLORS, crackWidth, headlineOf, type Headline } from './headline';
import { rowWidth, type Row } from './node';
import { isPluginCopy } from './prompt-files';
import { face, groundOf, ON_INK, ON_YELLOW, slabRows, TURNED, undoPress, writtenRows, type Ground, type SlabCut } from './slab';
import { cutEnd, widthOf, wrap } from './text';

// The poster above the prompt: PROMPT CONFLICT as tall as the room allows, a crack from it down between the order that
// was followed and the one that was not. It fits the rows it is given exactly: the letters shrink first, then the
// changes' own words leave (their buttons then open the list instead of writing), then the orders are cut.

export type Slab = { rows: Row[]; ground: Ground; width: number };
export type Poster = {
  columns: number;
  /** The pixel headline; absent where the room holds only a line of text. */
  headline?: Headline;
  title: string;
  slabs: Slab[];
  /** Rows each slab is painted to; the slabs stand side by side, or one above the other. */
  height: number;
  isStacked: boolean;
  /** Cells of the crack between the slabs. */
  strip: number;
  isMended: boolean;
  footer: Row;
  /** What the last press came to, in rows above the footer when the footer has no room for all of it. */
  said?: Row[];
};

export type PosterInput = {
  entry: PromptEntry;
  checks: Record<string, PromptCheck>;
  columns: number;
  rows: number;
  /** Conflicts waiting to be dismissed, this one included, and the entries open on the list. */
  waiting: number;
  open: number;
  said?: string;
  /** The side whose change is shown in place of the orders. */
  turned?: 'followed' | 'ignored';
  pathOf: (path: string) => string;
};

/** Below this the slabs stand one above the other. */
export const SIDE_BY_SIDE = 60;
const PAD = 2;
/** Text wider than this is hard to read back; a slab's ground goes on. */
const TEXT_MOST = 96;
/** No headline taller than this in pixels, so the orders stay near it. */
const LETTER_MOST = 40;

export const checkKey = (id: string, side: string): string => `${id}/${side}`;

const CUTS: SlabCut[] = [
  ...[2, 1].map((whyRows) => ({ isAiry: false, orderRows: Infinity, whyRows, isWhole: true, isTight: true })),
  { isAiry: false, orderRows: Infinity, whyRows: 2, isWhole: false },
  { isAiry: false, orderRows: 3, whyRows: 1, isWhole: false },
  { isAiry: false, orderRows: 2, whyRows: 1, isWhole: false },
  ...[2, 1].map((orderRows) => ({ isAiry: false, orderRows, whyRows: 0, isWhole: false, isBare: true })),
];

/** Headlines that fit `columns`, tallest first. */
function headlines(columns: number, isMended: boolean): Headline[] {
  const out: Headline[] = [];
  let widest = 0;
  for (let w = 3; ; w += 1) { if (headlineOf(columns, w, 5, isMended) === undefined) break; widest = w; }
  for (let h = Math.min(LETTER_MOST, Math.round(widest * 1.5)); h >= 5; h -= 1) {
    // Letters stay between half as wide as tall and three times it.
    for (let w = Math.min(widest, h * 3); w >= 3; w -= 1) {
      const head = headlineOf(columns, w, h, isMended);
      if (head !== undefined) { out.push(head); break; }
    }
  }
  return out;
}

const textWidth = (slab: number): number => Math.max(8, Math.min(TEXT_MOST, slab - PAD * 2));

function footerRow(input: PosterInput, isMended: boolean, isBare: boolean): Row {
  const button = (label: string) => face(label, COLORS.ink, COLORS.yellow), quiet = (label: string) => face(label, COLORS.cream, COLORS.quiet);
  const parts: Row[number][] = isMended
    ? [{ spans: button(input.waiting > 1 ? 'next conflict' : 'done'), press: { does: 'dismiss', id: input.entry.id }, hotkey: 'x' }, { text: ' ' }, { spans: quiet('undo'), press: undoPress(input.entry), hotkey: 'u' }, { text: ' ' }, { spans: quiet('the list'), press: { does: 'list' }, hotkey: 'l' }]
    : [{ spans: button('dismiss'), press: { does: 'dismiss', id: input.entry.id }, hotkey: 'x' }, { text: ' ' }, isBare ? { spans: quiet('see the fixes'), press: { does: 'turn', id: input.entry.id, side: 'ignored' }, hotkey: 'a' } : { spans: quiet(`the list (${input.open} open)`), press: { does: 'list' }, hotkey: 'l' }];
  // The smallest poster shows no reason why: the list's opened entry does.
  const why: Row = !isMended && isBare ? [{ text: ' ' }, { spans: quiet('the list'), press: { does: 'open', id: input.entry.id }, hotkey: 'l' }] : [];
  if (rowWidth([...parts, ...why]) <= input.columns) parts.push(...why);
  const room = input.columns - rowWidth(parts) - 2;
  const agent = input.entry.agent === undefined ? '' : `met by the ${input.entry.agent} agent · `, more = input.waiting > 1 ? `1 of ${input.waiting} · ` : '';
  const hint = input.said !== undefined ? input.said : [`${agent}${more}click, or ctrl+x tab and the letter`, `${agent}${more}click`].find((text) => widthOf(text) <= room) ?? `${agent}${more}`.replace(/ · $/, '');
  return room < 4 ? parts : [...parts, { text: `  ${cutEnd(hint, room)}`, isDim: input.said === undefined, isBold: input.said !== undefined }];
}

const bodyHeight = (slabs: readonly Slab[], isStacked: boolean): number => (isStacked ? slabs.reduce((sum, slab) => sum + slab.rows.length, 0) : Math.max(...slabs.map((slab) => slab.rows.length)));

/** The poster; what the last press came to stands whole, in the footer or in rows of its own above it. */
export function posterOf(input: PosterInput): Poster {
  const poster = drawnPoster(input), { said, columns } = input;
  if (said === undefined || poster.footer.some((part) => 'text' in part && part.text === `  ${said}`)) return poster;
  const lines = wrap(said, columns).slice(0, Math.max(1, input.rows - 4)), { said: _, ...rest } = input;
  return { ...drawnPoster({ ...rest, rows: input.rows - lines.length }), said: lines.map((text): Row => [{ text, isBold: true }]) };
}

function drawnPoster(input: PosterInput): Poster {
  const { entry, columns } = input, isMended = entry.state === 'fixed' && entry.written !== undefined && entry.moved !== true, isStacked = columns < SIDE_BY_SIDE;
  const title = isMended ? ' MENDED ' : ' PROMPT CONFLICT ';
  if (input.turned !== undefined && !isMended) return turnedPoster(input, input.turned);
  const slabsFor = (cut: SlabCut, split: number, strip: number, over: number): Slab[] => {
    const left = isStacked ? columns : split, right = isStacked ? columns : columns - split - strip;
    if (isMended) return mendedSlabs(input, cut, left, right, over);
    return (['followed', 'ignored'] as const).map((name, i) => {
      const width = i === 0 ? left : right;
      return { width, ground: groundOf(name), rows: slabRows({ entry, name, width: textWidth(width), pathOf: input.pathOf, check: input.checks[checkKey(entry.id, name)], hotkey: i === 0 ? 'b' : 'a' }, cut) };
    });
  };
  const built = (cut: SlabCut, headline: Headline | undefined): { poster: Poster; tall: number } => {
    const strip = headline?.strip ?? (isStacked ? 0 : crackWidth(4)), split = headline?.split ?? Math.floor((columns - strip) / 2), slabs = slabsFor(cut, split, strip, headline?.rows ?? 1), body = bodyHeight(slabs, isStacked);
    return { poster: { columns, ...(headline === undefined ? {} : { headline }), title, slabs, height: body, isStacked, strip, isMended, footer: footerRow(input, isMended, cut.isBare === true) }, tall: (headline?.rows ?? 1) + body + 1 };
  };
  const airy: SlabCut = { isAiry: true, orderRows: Infinity, whyRows: 3, isWhole: true };
  const heads = isStacked ? [] : headlines(columns, isMended), grown = (poster: Poster, tall: number): Poster => {
    // One row of ground under the text where there is room for it.
    const spare = Math.max(0, input.rows - tall);
    return { ...poster, height: poster.height + Math.min(1, spare) };
  };
  // Room for blank rows is worth letters a third smaller, a caption over the change letters down to this many pixels.
  const tallest = heads[0]?.h ?? 0, captioned: SlabCut = { ...airy, isAiry: false, whyRows: 2 }, captionedLeast = 7;
  for (const [cut, from] of [[airy, heads.filter((head) => head.h >= tallest * 0.66)], [captioned, heads.filter((head) => head.h >= captionedLeast)], ...CUTS.map((each) => [each, heads] as const)] as const) {
    for (const head of from) { const { poster, tall } = built(cut, head); if (tall <= input.rows) return grown(poster, tall); }
  }
  for (const cut of [airy, ...CUTS]) { const { poster, tall } = built(cut, undefined); if (tall <= input.rows) return grown(poster, tall); }
  return built(CUTS.at(-1)!, undefined).poster;
}

/** The poster turned to one side's change: the whole of it, and the button that writes it. */
function turnedPoster(input: PosterInput, name: 'followed' | 'ignored'): Poster {
  const { entry, columns } = input, other = name === 'followed' ? 'ignored' : 'followed', button = (label: string) => face(label, COLORS.ink, COLORS.yellow), quiet = (label: string) => face(label, COLORS.cream, COLORS.quiet);
  const rows = slabRows({ entry, name, width: textWidth(columns), pathOf: input.pathOf, check: input.checks[checkKey(entry.id, name)] }, TURNED), act = rows.pop()!;
  // Written only under the whole change: one that does not fit here is left to the list, which scrolls.
  const isWhole = rows.length + 2 <= input.rows, shown = isWhole ? rows : [...rows.slice(0, Math.max(1, input.rows - 3)), [{ text: '… longer than this window: open the list', color: groundOf(name).dim }]];
  const footerAs = (isShort: boolean): Row => [
    ...(isWhole ? act.map((part) => ('press' in part ? { ...part, spans: button(isShort && part.press.does === 'write' ? 'write' : part.spans.map((span) => span.text).join('').trim()), hotkey: 'a' } : part)) : [{ spans: button('the list'), press: { does: 'open' as const, id: entry.id }, hotkey: 'l' }]), { text: ' ' },
    { spans: quiet(isShort ? 'other file' : other === 'followed' ? 'or change the followed file' : 'or change the ignored file'), press: { does: 'turn', id: entry.id, side: other }, hotkey: 'b' }, { text: ' ' }, { spans: quiet('back'), press: { does: 'back', id: entry.id }, hotkey: 'x' },
  ];
  const footer = rowWidth(footerAs(false)) <= columns ? footerAs(false) : footerAs(true), room = columns - rowWidth(footer) - 2;
  return { columns, title: ' PROMPT CONFLICT ', slabs: [{ width: columns, ground: groundOf(name), rows: shown }], height: shown.length, isStacked: true, strip: 0, isMended: false, footer: input.said === undefined || room < 4 ? footer : [...footer, { text: `  ${cutEnd(input.said, room)}`, isBold: true }] };
}

function mendedSlabs(input: PosterInput, cut: SlabCut, left: number, right: number, over: number): Slab[] {
  const { entry } = input, width = textWidth(right), written = entry.written!, say = (text: string, isBold = false): Row[] => wrap(text, width).map((line): Row => [{ text: line, color: ON_YELLOW.text, isBold }]);
  const told = [...say('Claude is told.', true), ...say('New chats load it.')];
  // Stacked, the second slab's rows stand between the change and the footer's undo: counted, and left out where the room is too short for both.
  const isStacked = input.columns < SIDE_BY_SIDE, isTold = !isStacked || input.rows - over - 2 - told.length >= 3, below = isStacked && isTold ? told.length : 0;
  // The left slab's own rows are never cut for this warning: a change that will not last must say so.
  const warning = isPluginCopy(written.real) ? wrap('A plugin’s installed copy: its next update writes over this.', textWidth(left)).map((line): Row => [{ text: line, color: ON_YELLOW.text, isBold: true }]) : [];
  return [
    { width: left, ground: ON_YELLOW, rows: [...writtenRows(entry, textWidth(left), input.pathOf, { isAiry: cut.isAiry, changeRows: cut.isWhole ? Infinity : Math.max(2, input.rows - over - 2 - warning.length - below) }), ...warning] },
    ...(isTold ? [{ width: right, ground: ON_YELLOW, rows: told }] : []),
  ];
}

/** The crack under a one-line title is drawn as if a headline of no height stood over it. */
export const crackFrom = (poster: Poster): number => (poster.headline?.rows ?? 0) * 2;

/** The ground beside the title line of a poster with no room for pixels. */
export const titleGrounds = (poster: Poster): { color: string; ground: string }[] => (poster.isMended ? [{ color: ON_YELLOW.text, ground: ON_YELLOW.fill }] : [{ color: ON_YELLOW.text, ground: ON_YELLOW.fill }, { color: COLORS.yellow, ground: ON_INK.fill }]);
