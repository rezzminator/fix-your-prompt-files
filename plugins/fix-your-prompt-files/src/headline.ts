// The poster's pixels: letters drawn at any size, the crack that splits the poster, and the seam that mends it.
// A pixel is half a cell high ('▀' paints two), so it is about square.

export const COLORS = {
  yellow: '#ffc400', ink: '#16130c', red: '#ff3b1f', core: '#fff1c9', cream: '#fff3d6',
  dimOnYellow: '#5a4700', dimOnInk: '#b8a878', oldOnYellow: '#a01a00', newOnYellow: '#0b5a1e', oldOnInk: '#ff8a73', newOnInk: '#9be28f', quiet: '#4a4334',
} as const;

export type Pixel = string;

type Letter = { width: number; isOn: (x: number, y: number) => boolean };

/** How thick a letter's upright and level strokes are at a size. */
const strokes = (w: number, h: number): { sx: number; sy: number } => {
  const sx = Math.max(1, Math.round(w * 0.26));
  return { sx, sy: Math.max(1, Math.min(sx, Math.floor(h / 5))) };
};

function letterAt(letter: string, w: number, h: number): Letter {
  const { sx, sy } = strokes(w, h), mid = Math.floor((h - sy) / 2), isMid = (y: number) => y >= mid && y < mid + sy;
  const isTop = (y: number) => y < sy, isEnd = (y: number) => y >= h - sy;
  /** A corner cell cut away, so a round letter does not read as a box. */
  const round = Math.max(1, Math.floor(Math.min(sx, sy) / 1.5));
  const isCut = (dx: number, dy: number) => dx + dy < round;
  switch (letter) {
    case 'P': case 'R': return {
      width: w,
      isOn: (x, y) => {
        if (x < sx) return true;
        if (y < mid + sy) return !isCut(w - 1 - x, y) && !(letter === 'P' && isCut(w - 1 - x, mid + sy - 1 - y)) && (isTop(y) || isMid(y) || x >= w - sx);
        if (letter === 'P') return false;
        const reach = (y - mid - sy + 1) / (h - mid - sy), left = Math.round((w - sx) * (0.45 + 0.55 * reach));
        return x >= left && x < left + sx;
      },
    };
    case 'O': return { width: w, isOn: (x, y) => !isCut(Math.min(x, w - 1 - x), Math.min(y, h - 1 - y)) && (x < sx || x >= w - sx || isTop(y) || isEnd(y)) };
    case 'D': return { width: w, isOn: (x, y) => !isCut(w - 1 - x, Math.min(y, h - 1 - y)) && (x < sx || x >= w - sx || isTop(y) || isEnd(y)) };
    case 'C': return { width: w, isOn: (x, y) => !isCut(x, Math.min(y, h - 1 - y)) && (x < sx || isTop(y) || isEnd(y)) };
    case 'E': return { width: w, isOn: (x, y) => x < sx || isTop(y) || isEnd(y) || (isMid(y) && x < w - (w > 4 ? sx : 0)) };
    case 'F': return { width: w, isOn: (x, y) => x < sx || isTop(y) || (isMid(y) && x < w - (w > 3 ? sx : 0)) };
    case 'L': return { width: w, isOn: (x, y) => x < sx || isEnd(y) };
    case 'I': return { width: sx, isOn: () => true };
    case 'T': {
      const wide = w + ((w - sx) % 2), stem = (wide - sx) / 2;
      return { width: wide, isOn: (x, y) => isTop(y) || (x >= stem && x < stem + sx) };
    }
    case 'N': {
      const wide = w + Math.max(1, Math.round(w * 0.12));
      return { width: wide, isOn: (x, y) => { const left = Math.round((wide - sx) * (y / (h - 1))); return x < sx || x >= wide - sx || (x >= left && x < left + sx); } };
    }
    case 'M': {
      const grown = w + Math.max(1, Math.round(w * 0.35)), wide = grown + ((grown - sx) % 2), deep = Math.max(2, Math.round(h * 0.6));
      return { width: wide, isOn: (x, y) => {
        if (x < sx || x >= wide - sx) return true;
        const left = Math.round(((wide - sx) / 2) * Math.min(1, y / (deep - 1)));
        return y < deep && ((x >= left && x < left + sx) || (x <= wide - 1 - left && x > wide - 1 - left - sx));
      } };
    }
    // The tick on a mended poster.
    case '✓': {
      const wide = Math.round(h * 1.3), thick = Math.max(2, Math.round(h * 0.28)), turn = Math.round(wide * 0.34);
      return { width: wide, isOn: (x, y) => { const low = x < turn ? h - thick - (turn - x) : h - thick - Math.round((x - turn) * (h - thick) / (wide - turn)); return y >= low && y < low + thick; } };
    }
    default: throw new Error(`no letter ${letter}`);
  }
}

const spaceOf = (w: number): number => Math.max(1, Math.round(w * 0.22));

/** A word as pixels: rows of on and off. */
export function wordPixels(word: string, w: number, h: number): boolean[][] {
  const letters = [...word].map((letter) => letterAt(letter, w, h)), gap = Array<boolean>(spaceOf(w)).fill(false);
  return Array.from({ length: h }, (_, y) => letters.flatMap((letter, i) => [...(i === 0 ? [] : gap), ...Array.from({ length: letter.width }, (_cell, x) => letter.isOn(x, y))]));
}

export const wordWidth = (word: string, w: number): number => [...word].reduce((sum, letter) => sum + letterAt(letter, w, 5).width, 0) + spaceOf(w) * ([...word].length - 1);

/** How wide the crack's own strip is beside letters of a size. */
export const crackWidth = (w: number): number => (w < 5 ? 4 : Math.max(5, Math.round(w * 0.9) | 1));

/** Where the crack is at each pixel row of its strip: a bolt that leans one way, jerks back, and leans again. */
function boltAt(y: number, width: number): number {
  const reach = width / 2 - 1.2, lean = width * 1.05, jerk = Math.max(1.2, width * 0.3), period = lean + jerk, at = ((y % period) + period) % period;
  return width / 2 + (at < lean ? reach * (1 - 2 * (at / lean)) : reach * (-1 + 2 * ((at - lean) / jerk)));
}

/** The strip between the two slabs, `rows` pixels from `from` down: yellow, the red crack, ink. */
export function crackPixels(width: number, from: number, rows: number, isMended: boolean): Pixel[][] {
  const half = Math.max(0.55, width * 0.075);
  return Array.from({ length: rows }, (_, i) => {
    const y = from + i, steps = [0, 0.25, 0.5, 0.75, 1].map((part) => boltAt(y + part, width));
    const left = Math.min(...steps) - half, right = Math.max(...steps) + half, isStitch = isMended && y % 4 === 1;
    return Array.from({ length: width }, (_cell, x) => {
      const at = x + 0.5;
      if (isMended) return at > left && at < right ? COLORS.dimOnYellow : isStitch && at > left - 2 && at < right + 2 ? COLORS.ink : COLORS.yellow;
      if (at < left) return COLORS.yellow;
      if (at > right) return COLORS.ink;
      return width >= 13 && at > left + half * 0.7 && at < right - half * 0.7 ? COLORS.core : COLORS.red;
    });
  });
}

/** A headline's measures: the letters' size, the word left of the crack and the one right of it, and where the crack stands. */
export type Headline = { columns: number; rows: number; w: number; h: number; top: number; left: number; split: number; strip: number; isMended: boolean };

/** Cells kept right of a mended poster's seam, for the words that stand there. */
const SEAM_ROOM = 22;

const wordsOf = (isMended: boolean): [string, string] => (isMended ? ['MENDED', '✓'] : ['PROMPT', 'CONFLICT']);

/** The headline of letters `w` by `h` pixels in `columns`, or undefined where it does not fit. */
export function headlineOf(columns: number, w: number, h: number, isMended: boolean): Headline | undefined {
  const [one, two] = wordsOf(isMended), strip = crackWidth(w), a = wordWidth(one, w), b = isMended ? wordPixels(two, w, h)[0]!.length : wordWidth(two, w);
  const spare = columns - a - b - strip - (w > 4 ? 2 : 0);
  if (spare < 2) return undefined;
  // The smallest letters keep one pixel over them and none under: three rows of cells in all.
  const edge = Math.min(Math.floor(spare / 2), w * 2), air = Math.round(h * 0.16), tall = h < 6 ? h + 1 : h + air * 2;
  // A mended poster gives its words the room: the seam stands where the crack does, or right after the word when that is wider.
  const split = isMended ? Math.max(edge + a + 2, Math.round(columns * 0.55)) : Math.floor((spare - 2 * edge) / 2) + edge + a + (w > 4 ? 1 : 0);
  if (isMended && columns - split - strip < Math.max(b + 3, SEAM_ROOM)) return undefined;
  return { columns, rows: Math.ceil(tall / 2), w, h, top: Math.max(1, air), left: isMended ? edge : split - a - (w > 4 ? 1 : 0), split, strip, isMended };
}

/** How long the arrival lasts, and how fast the crack and the dark behind it run, in parts of it. */
export const ARRIVAL_MS = 900;
const FALL = 0.4;

/**
 * The headline's pixels at `time` (0 to 1) of its arrival: whole and yellow at first, then the crack shoots down and the
 * right half turns dark outward from it. At 1 it stands still.
 */
export function headlinePixels(head: Headline, time: number): Pixel[][] {
  const [one, two] = wordsOf(head.isMended), tall = head.rows * 2, a = wordPixels(one, head.w, head.h), b = wordPixels(two, head.w, head.h);
  const strip = crackPixels(head.strip, 0, tall, head.isMended), dark = head.split + head.strip, startB = head.isMended ? dark + 2 : dark + (head.w > 4 ? 1 : 0);
  return Array.from({ length: tall }, (_, y) => {
    const reached = (y / tall) * FALL, isCracked = time >= 1 || time > reached;
    const front = time >= 1 ? head.columns : dark + ((time - reached) / (1 - FALL)) * (head.columns - dark) * 1.05;
    return Array.from({ length: head.columns }, (_cell, x) => {
      const inA = a[y - head.top]?.[x - head.left] === true, inB = b[y - head.top]?.[x - startB] === true;
      if (x < head.split) return inA ? COLORS.ink : COLORS.yellow;
      if (x < dark) return isCracked ? strip[y]![x - head.split]! : COLORS.yellow;
      const isDark = !head.isMended && isCracked && x < front;
      return inB ? (isDark ? COLORS.yellow : COLORS.ink) : isDark ? COLORS.ink : COLORS.yellow;
    });
  });
}

/** A run of cells of one look: its characters, the ink and the ground. */
export type PixelRun = { text: string; color: string; ground: string };

/** Pixel rows folded two to a line of cells, equal neighbours in one run. */
export function pixelRuns(pixels: readonly (readonly Pixel[])[]): PixelRun[][] {
  const lines: PixelRun[][] = [];
  for (let y = 0; y < pixels.length; y += 2) {
    const upper = pixels[y]!, lower = pixels[y + 1] ?? upper, line: PixelRun[] = [];
    upper.forEach((color, x) => {
      const ground = lower[x]!, ch = color === ground ? ' ' : '▀', last = line.at(-1);
      if (last !== undefined && last.ground === ground && (last.color === color || ch === ' ')) last.text += ch;
      else line.push({ text: ch, color, ground });
    });
    lines.push(line);
  }
  return lines;
}
