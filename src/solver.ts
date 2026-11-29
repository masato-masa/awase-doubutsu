// ソルバー。出現が固定なので、盤の状態は「何手目か」と盤だけで決まる。
// 1 手ずつ層にして、同じ盤を束ねながら幅優先で進める（BFS と反復深化は同じ最短手数を返す）。
// ヒント（遊んでいる途中の盤から最短手順）にも、面の検証にも使う。
import { DIR_CHARS, MAX_TIER, hasTier, linesOf, step, type Dir, type LevelDef } from './logic.ts';

type Lv = Pick<LevelDef, 'rows' | 'cols' | 'spawns' | 'target'>;

export interface Solved {
  /** 最少手数（届かなければ -1） */
  par: number;
  /** 最少手数で届く手順の数（向きの並びとして数える） */
  count: number;
  /** 最短手順の 1 つ（U R D L） */
  sol: string;
  /** 展開した盤の数（難度の目安） */
  nodes: number;
  /** 層の幅が cap を超えて打ち切った */
  capped: boolean;
}

/** 盤を 1 つの数にする（9 進。段階は 0..8、16 マスでも 2^53 に収まる）。 */
export function keyOf(b: Uint8Array): number {
  let k = 0;
  for (let i = 0; i < b.length; i++) k = k * 9 + b[i]!;
  return k;
}

/** 4 方向ぶんの「行ごとのマス番号」を 1 本の配列にしたもの（先頭が進行方向の先端） */
const flatLines = (rows: number, cols: number, dir: Dir): { idx: Int16Array; len: number; n: number } => {
  const ls = linesOf(rows, cols, dir);
  const len = ls[0]!.length;
  const idx = new Int16Array(ls.length * len);
  ls.forEach((l, i) => l.forEach((c, k) => (idx[i * len + k] = c)));
  return { idx, len, n: ls.length };
};

/**
 * from の盤・moves 手目から、maxDepth 手以内に target を作る最少手数を求める。
 * cap: 1 層に持つ盤の数の上限、maxNodes: 展開する盤の総数の上限（超えたら打ち切る）。
 * 速さのため、盤は平らな配列に詰め、new を避けて展開する（規則は logic.ts の slide / placeSpawn と同じ。audit で突き合わせる）。
 */
export function solve(lv: Lv, from: Uint8Array, moves: number, maxDepth: number, cap = 2_000_000, maxNodes = Infinity): Solved {
  const size = from.length;
  const L = ([0, 1, 2, 3] as Dir[]).map((d) => flatLines(lv.rows, lv.cols, d));
  if (hasTier(from, lv.target)) return { par: 0, count: 1, sol: '', nodes: 0, capped: false };
  let boards = new Uint8Array(from);
  let counts = new Float64Array([1]);
  let nLayer = 1;
  const prevs: Int32Array[] = [new Int32Array([-1])];
  const dirsH: Uint8Array[] = [new Uint8Array([0])];
  const out = new Uint8Array(size);
  let nodes = 0;
  const target = lv.target;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const sp = lv.spawns[moves + depth - 1];
    let capN = Math.max(64, nLayer * 3);
    let nb = new Uint8Array(capN * size);
    let nc = new Float64Array(capN);
    let np = new Int32Array(capN);
    let nd = new Uint8Array(capN);
    const map = new Map<number, number>();
    let m = 0;
    let wins = 0;
    let sol = '';
    for (let s = 0; s < nLayer; s++) {
      if (++nodes > maxNodes) return { par: -1, count: 0, sol: '', nodes, capped: true };
      const off = s * size;
      for (let d = 0; d < 4; d++) {
        const { idx, len, n: nl } = L[d]!;
        out.fill(0);
        let changed = false;
        let won = false;
        for (let li = 0; li < nl; li++) {
          let w = 0;
          let lastMerged = false;
          const base = li * len;
          for (let k = 0; k < len; k++) {
            const from_ = idx[base + k]!;
            const v = boards[off + from_]!;
            if (!v) continue;
            if (w > 0 && !lastMerged && out[idx[base + w - 1]!] === v && v < MAX_TIER) {
              out[idx[base + w - 1]!] = v + 1;
              lastMerged = true;
              changed = true;
              if (v + 1 === target) won = true;
            } else {
              const to = idx[base + w]!;
              out[to] = v;
              lastMerged = false;
              if (to !== from_) changed = true;
              w++;
            }
          }
        }
        if (!changed) continue;
        if (won) {
          if (!wins) {
            sol = DIR_CHARS[d]!;
            let si = s;
            for (let h = depth - 1; h >= 1; h--) {
              sol = DIR_CHARS[dirsH[h]![si]!]! + sol;
              si = prevs[h]![si]!;
            }
          }
          wins += counts[s]!;
          continue;
        }
        if (sp) {
          for (let k = 0; k < size; k++) {
            const c = (sp[1] + k) % size;
            if (!out[c]) {
              out[c] = sp[0];
              break;
            }
          }
        }
        let key = 0;
        for (let k = 0; k < size; k++) key = key * 9 + out[k]!;
        const ex = map.get(key);
        if (ex !== undefined) nc[ex] = nc[ex]! + counts[s]!;
        else {
          if (m === capN) {
            capN *= 2;
            const b2 = new Uint8Array(capN * size);
            b2.set(nb);
            nb = b2;
            const c2 = new Float64Array(capN);
            c2.set(nc);
            nc = c2;
            const p2 = new Int32Array(capN);
            p2.set(np);
            np = p2;
            const d2 = new Uint8Array(capN);
            d2.set(nd);
            nd = d2;
          }
          nb.set(out, m * size);
          nc[m] = counts[s]!;
          np[m] = s;
          nd[m] = d;
          map.set(key, m);
          m++;
        }
      }
    }
    if (wins) return { par: depth, count: wins, sol, nodes, capped: false };
    if (m === 0) return { par: -1, count: 0, sol: '', nodes, capped: false };
    if (m > cap || nodes > maxNodes) return { par: -1, count: 0, sol: '', nodes, capped: true };
    boards = nb;
    counts = nc;
    nLayer = m;
    prevs.push(np);
    dirsH.push(nd);
  }
  return { par: -1, count: 0, sol: '', nodes, capped: false };
}

/** 遊んでいる途中の盤から、最短手順の次の 1 手（届かなければ null） */
export function hintFrom(lv: Lv, board: Uint8Array, moves: number, limit: number): { dir: Dir; left: number } | null {
  const r = solve(lv, board, moves, limit - moves);
  if (r.par <= 0) return null;
  return { dir: DIR_CHARS.indexOf(r.sol[0]!) as Dir, left: r.par };
}

/** でたらめ（向きを一様に選ぶ）に limit 手まで遊んで、target を作れる割合。 */
export function randomRate(lv: Lv & { limit: number }, init: Uint8Array, rng: () => number, trials: number): number {
  let ok = 0;
  for (let t = 0; t < trials; t++) {
    let b = init;
    for (let m = 0; m < lv.limit; m++) {
      const opts: Dir[] = [];
      const res: (ReturnType<typeof step>)[] = [];
      for (const d of [0, 1, 2, 3] as Dir[]) {
        const s = step(lv, b, m, d);
        if (s) {
          opts.push(d);
          res.push(s);
        }
      }
      if (!opts.length) break;
      const s = res[Math.floor(rng() * opts.length)]!;
      if (s.won) {
        ok++;
        break;
      }
      b = s.board;
    }
  }
  return ok / trials;
}
