// あわせどうぶつの規則。盤は行優先の Uint8Array（0 = 空き、1..MAX = どうぶつの段階）。
// 画面からも、ソルバー・面の生成・audit からも同じ関数を使う（規則の出どころはここだけ）。

export const MAX_TIER = 8;
export const NAMES = ['', 'ひよこ', 'ねずみ', 'うさぎ', 'ねこ', 'いぬ', 'くま', 'ライオン', 'ぞう'] as const;
/** 0 上 / 1 右 / 2 下 / 3 左 */
export type Dir = 0 | 1 | 2 | 3;
export const DIR_CHARS = 'URDL';
export const DIR_ARROWS = ['↑', '→', '↓', '←'] as const;
export const DIR_NAMES = ['うえ', 'みぎ', 'した', 'ひだり'] as const;

/** 出現: 段階 t のどうぶつが、マス cell へ出る（埋まっていれば行優先で次の空きマス）。 */
export type Spawn = readonly [tier: number, cell: number];

export interface LevelDef {
  id: string;
  rows: number;
  cols: number;
  /** 初期の盤。行ごとの文字列（'.' 空き、'1'..'8' 段階） */
  init: string[];
  /** 1 手ごとに出る順番（長さ = limit） */
  spawns: Spawn[];
  target: number;
  par: number;
  /** 手数の上限（par + 4） */
  limit: number;
  /** 最短手順（U R D L の文字列、長さ = par） */
  sol: string;
}

export const LIMIT_EXTRA = 4;
export const starsFor = (moves: number, par: number): 1 | 2 | 3 => (moves <= par ? 3 : moves <= par + 2 ? 2 : 1);

export function parseInit(rows: string[]): Uint8Array {
  const b = new Uint8Array(rows.length * rows[0]!.length);
  let k = 0;
  for (const r of rows) for (const ch of r) b[k++] = ch === '.' ? 0 : Number(ch);
  return b;
}
export function formatInit(b: Uint8Array, rows: number, cols: number): string[] {
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    let s = '';
    for (let c = 0; c < cols; c++) s += b[r * cols + c] ? String(b[r * cols + c]) : '.';
    out.push(s);
  }
  return out;
}

/** 行（列）ごとのマス番号。先頭 = 進行方向の先端。 */
const lineCache = new Map<number, number[][]>();
export function linesOf(rows: number, cols: number, dir: Dir): number[][] {
  const key = rows * 1000 + cols * 10 + dir;
  let v = lineCache.get(key);
  if (v) return v;
  v = [];
  if (dir === 0 || dir === 2) {
    for (let c = 0; c < cols; c++) {
      const l: number[] = [];
      for (let k = 0; k < rows; k++) l.push((dir === 0 ? k : rows - 1 - k) * cols + c);
      v.push(l);
    }
  } else {
    for (let r = 0; r < rows; r++) {
      const l: number[] = [];
      for (let k = 0; k < cols; k++) l.push(r * cols + (dir === 3 ? k : cols - 1 - k));
      v.push(l);
    }
  }
  lineCache.set(key, v);
  return v;
}

export interface SlideMove {
  from: number;
  to: number;
  /** 先に着いている仲間とぶつかって 1 つ上の段階になる */
  merge: boolean;
  /** 動いたあとの段階（合体なら進化後） */
  tier: number;
}
export interface SlideResult {
  board: Uint8Array;
  changed: boolean;
  moves: SlideMove[];
  /** 合体してできたマスと、その段階 */
  merged: { cell: number; tier: number }[];
}

/** 全員を 1 方向へ滑らせ、同じ段階が隣り合えば 1 つ上へ合体する（2048 と同じ。1 手で 1 回だけ）。 */
export function slide(board: Uint8Array, rows: number, cols: number, dir: Dir, detail = false): SlideResult {
  const out = new Uint8Array(board.length);
  const moves: SlideMove[] = [];
  const merged: { cell: number; tier: number }[] = [];
  let changed = false;
  for (const line of linesOf(rows, cols, dir)) {
    let w = 0;
    let lastMerged = false;
    for (let k = 0; k < line.length; k++) {
      const from = line[k]!;
      const v = board[from]!;
      if (!v) continue;
      if (w > 0 && !lastMerged && out[line[w - 1]!] === v && v < MAX_TIER) {
        const to = line[w - 1]!;
        out[to] = v + 1;
        lastMerged = true;
        changed = true;
        if (detail) {
          moves.push({ from, to, merge: true, tier: v + 1 });
          merged.push({ cell: to, tier: v + 1 });
        }
      } else {
        const to = line[w]!;
        out[to] = v;
        lastMerged = false;
        if (to !== from) changed = true;
        if (detail) moves.push({ from, to, merge: false, tier: v });
        w++;
      }
    }
  }
  return { board: out, changed, moves, merged };
}

/** 出現させる。置いたマス（空きが無ければ -1）。盤は書き換える。 */
export function placeSpawn(board: Uint8Array, sp: Spawn | undefined): number {
  if (!sp) return -1;
  const n = board.length;
  for (let k = 0; k < n; k++) {
    const c = (sp[1] + k) % n;
    if (!board[c]) {
      board[c] = sp[0];
      return c;
    }
  }
  return -1;
}

export const hasTier = (b: Uint8Array, t: number): boolean => {
  for (let i = 0; i < b.length; i++) if (b[i] === t) return true;
  return false;
};
export const maxTier = (b: Uint8Array): number => {
  let m = 0;
  for (let i = 0; i < b.length; i++) if (b[i]! > m) m = b[i]!;
  return m;
};

export interface Step {
  /** 滑らせた直後（出現前）の盤 */
  merged: Uint8Array;
  /** 出現後の盤 */
  board: Uint8Array;
  slide: SlideResult;
  spawnCell: number;
  spawnTier: number;
  won: boolean;
}

/** 1 手すすめる。動かせない向きなら null。moves = これまでの手数。 */
export function step(lv: Pick<LevelDef, 'rows' | 'cols' | 'spawns' | 'target'>, board: Uint8Array, moves: number, dir: Dir, detail = false): Step | null {
  const s = slide(board, lv.rows, lv.cols, dir, detail);
  if (!s.changed) return null;
  const merged = s.board;
  const won = hasTier(merged, lv.target);
  const next = merged.slice();
  const sp = lv.spawns[moves];
  const spawnCell = won ? -1 : placeSpawn(next, sp);
  return { merged, board: next, slide: s, spawnCell, spawnTier: spawnCell >= 0 ? sp![0] : 0, won };
}

export const validDirs = (lv: Pick<LevelDef, 'rows' | 'cols'>, b: Uint8Array): Dir[] => {
  const r: Dir[] = [];
  for (const d of [0, 1, 2, 3] as Dir[]) if (slide(b, lv.rows, lv.cols, d).changed) r.push(d);
  return r;
};

export const levelBoard = (lv: Pick<LevelDef, 'init'>): Uint8Array => parseInit(lv.init);
