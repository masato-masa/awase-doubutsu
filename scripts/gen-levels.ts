// 面の生成。  npm run levels   （src/levels.json を作り直す）
//
// 出現列を設計 → ソルバーで検証、の順で作る。
//   1. 初期配置を決め、でたらめに数手あそぶ「手筋」を作る。出現のどうぶつは盤に今いる段階を多めに選ぶ
//      （そろえば合体できる＝詰めパズルの材料になる）。出現マスは手筋ごとに固定。
//   2. 手筋の途中で一番進化したどうぶつを目標にして、ソルバーで最少手数 par と最少解の数を数える。
//   3. par がワールドの範囲・最少解が少ない・探索が軽い、の面だけ採用する。
// すべてのでたらめは（ワールド番号, 試行番号）→ シードで決まるので、同じ面が必ず再現できる。
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  LIMIT_EXTRA,
  formatInit,
  hasTier,
  maxTier,
  placeSpawn,
  slide,
  validDirs,
  type Dir,
  type LevelDef,
  type Spawn,
} from '../src/logic.ts';
import { randomRate, solve } from '../src/solver.ts';
import { themeValue, type ThemeKind } from './themes.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WorldCfg {
  name: string;
  /** このワールドの「問い」（README・バックログ用。画面には出さない） */
  question: string;
  rows: number;
  cols: number;
  /** 初期のどうぶつの数 */
  init: [number, number];
  /** 初期の段階の重み（先頭が段階 1） */
  initW: number[];
  /** 初期の質量の範囲 */
  initMass: [number, number];
  /** 初期配置を、質量を 2 のべきに分けて作る（大きいどうぶつが初めからいる面用） */
  initBinary?: boolean;
  /** 手筋の長さ */
  plan: [number, number];
  /** 採用する par */
  par: [number, number];
  /** 採用する最少解の数の上限 */
  maxCount: number;
  /** 探索ノード数の上限（ヒントを速く出すため） */
  maxNodes: number;
  /** 手筋で 1 手ごとに「盤にいる段階をまねる」確率 */
  mimic: number;
  /** 出現する段階の上限（低いほど、高い目標まで長い手順が要る） */
  spawnCap: number;
  /** 目標にする段階の範囲 */
  targets: [number, number];
  /** 目標を作ったときの余りの質量の上限（小さいほど、ぎりぎりの面） */
  maxSlack: number;
  /** 山登りの回数 */
  iters: number;
  /** 出現の段階を、質量がちょうど合うようにあらかじめ決める（深い面・大きい目標の面用） */
  exact: boolean;
  /** exact の面で、出現マスを先読みで選ぶ確率（残りはでたらめ） */
  look: number;
  /** 山登りの打ち切り（改善なしの連続回数・探索量 = maxNodes × budget） */
  stale: number;
  budget: number;
  /** ワールドの問いを表す物差しと、その下限 */
  theme: ThemeKind;
  themeMin: number;
  /** 候補にするときの問いの下限（採用の themeMin 以下。小さいほど候補が多く残る） */
  themeGen: number;
}

export const PER_WORLD = 5;
const W = (c: Omit<WorldCfg, 'themeMin' | 'themeGen' | 'theme' | 'exact' | 'look' | 'stale' | 'budget'> & Partial<Pick<WorldCfg, 'themeMin' | 'themeGen' | 'theme' | 'exact' | 'look' | 'stale' | 'budget'>>): WorldCfg => ({ theme: 'none', themeMin: 0, themeGen: 0, exact: false, look: 0, stale: 40, budget: 12, ...c });
export const WORLDS: WorldCfg[] = [
  W({ name: 'もりの いりぐち', question: 'あわせる（同じ子がとなりあうと進化する）', rows: 3, cols: 3, init: [2, 4], initW: [55, 30, 10, 5], initMass: [3, 9], plan: [3, 6], par: [3, 4], maxCount: 6, maxNodes: 4000, mimic: 0.8, spawnCap: 2, targets: [3, 3], iters: 120, maxSlack: 3 }),
  W({ name: 'はたけ', question: 'かどへ寄せる（2 つの向きだけで作る）', rows: 4, cols: 3, init: [3, 5], initW: [55, 30, 10, 5], initMass: [4, 14], plan: [4, 8], par: [4, 6], maxCount: 8, maxNodes: 8000, mimic: 0.75, spawnCap: 2, targets: [4, 4], iters: 120, maxSlack: 3, theme: 'corner', themeMin: 1, themeGen: 1 }),
  W({ name: 'かわべ', question: '出てくるマスを読む（出現が 1 マスずれると届かない）', rows: 4, cols: 4, init: [2, 4], initW: [], initMass: [1, 5], initBinary: true, plan: [6, 8], par: [6, 8], maxCount: 40, maxNodes: 40000, mimic: 0.7, spawnCap: 2, targets: [4, 4], iters: 150, maxSlack: 3, exact: true, theme: 'spawn', themeMin: 0.5, themeGen: 0.4 }),
  W({ name: 'ひろば', question: '先に作る順番（目先の合体を選ぶと届かない）', rows: 4, cols: 4, init: [2, 5], initW: [], initMass: [2, 9], initBinary: true, plan: [7, 9], par: [7, 9], maxCount: 40, maxNodes: 60000, mimic: 0.65, spawnCap: 2, targets: [5, 5], iters: 150, maxSlack: 3, exact: true, theme: 'greedy', themeMin: 1 }),
  W({ name: 'おか', question: '長い手順を作りきる（くま、par 9〜11）', rows: 4, cols: 4, init: [3, 6], initW: [], initMass: [10, 24], initBinary: true, plan: [9, 11], par: [9, 11], maxCount: 60, maxNodes: 100000, mimic: 0.6, spawnCap: 3, look: 0.3, targets: [6, 6], iters: 150, maxSlack: 3, exact: true }),
  W({ name: 'やま', question: 'くまを大きく育てる（質量のぎりぎり）', rows: 4, cols: 4, init: [4, 7], initW: [], initMass: [8, 22], initBinary: true, plan: [11, 12], par: [11, 12], maxCount: 60, maxNodes: 160000, mimic: 0.6, spawnCap: 3, targets: [6, 6], iters: 150, maxSlack: 3, exact: true, look: 0.5 }),
  W({ name: 'さばく', question: 'ライオンを作る（初めから大きい子がいる）', rows: 4, cols: 4, init: [4, 7], initW: [], initMass: [32, 52], initBinary: true, plan: [11, 13], par: [11, 13], maxCount: 60, maxNodes: 220000, mimic: 0.55, spawnCap: 3, targets: [7, 7], iters: 150, maxSlack: 6, exact: true, look: 0.5 }),
  W({ name: 'サバンナ', question: 'ぞうを作る（ライオンがいる）', rows: 4, cols: 4, init: [4, 7], initW: [], initMass: [90, 112], initBinary: true, plan: [12, 14], par: [11, 14], maxCount: 400, maxNodes: 500000, mimic: 0.5, spawnCap: 3, targets: [8, 8], iters: 150, maxSlack: 10, exact: true, look: 0.6 }),
];

export interface Cand {
  level: Omit<LevelDef, 'id'>;
  /** 難度の指標 */
  nodes: number;
  count: number;
  rate: number;
  score: number;
  trial: number;
  /** ワールドの問いの物差しの値 */
  theme: number;
}

export const why: Record<string, number> = {};
const W_ = (k: string): null => ((why[k] = (why[k] ?? 0) + 1), null);
export const stats: Record<string, number> | null = process.env.STATS ? {} : null;
export const seedOf = (wi: number, trial: number): number => (wi + 1) * 1_000_003 + trial * 7919 + 20261129;

const RATE_TRIALS = 1500;

/** 難度の 1 つの数値。par が大きく・探索が広く・でたらめでは届きにくいほど大きい。 */
export const scoreOf = (par: number, nodes: number, rate: number): number =>
  par + Math.log10(nodes + 1) + -Math.log10(Math.max(rate, 0.001));

const massOf = (b: Uint8Array): number => {
  let m = 0;
  for (const v of b) if (v) m += 2 ** (v - 1);
  return m;
};

/** cnt 個の出現の段階（1..cap）で、質量（2^(段階-1)）の合計がちょうど R になる並びを、一様にえらぶ。なければ null。 */
function composeTiers(cnt: number, R: number, cap: number, rng: () => number): number[] | null {
  // ways[i][r] = 残り i 個で質量 r をつくる並びの数（浮動小数。桁があふれない範囲）
  const ways: Float64Array[] = [new Float64Array(R + 1)];
  ways[0]![0] = 1;
  for (let i = 1; i <= cnt; i++) {
    const w = new Float64Array(R + 1);
    for (let r = 0; r <= R; r++) for (let t = 1; t <= cap; t++) if (r >= 2 ** (t - 1)) w[r] = w[r]! + ways[i - 1]![r - 2 ** (t - 1)]!;
    ways.push(w);
  }
  if (!ways[cnt]![R]) return null;
  const out: number[] = [];
  let r = R;
  for (let i = cnt; i >= 1; i--) {
    let x = rng() * ways[i]![r]!;
    for (let t = 1; t <= cap; t++) {
      const m = 2 ** (t - 1);
      if (r < m) break;
      const wv = ways[i - 1]![r - m]!;
      if (x < wv) {
        out.push(t);
        r -= m;
        break;
      }
      x -= wv;
    }
  }
  return out.length === cnt ? out : null;
}

/**
 * 手筋を作って、ソルバーで検証する。採用できなければ null。
 * 手筋は「どうぶつの数が減る向きを選びがち」にして、目標の段階を作ったとき余りの質量が小さい（= ぎりぎり）ものだけ使う。
 * 余りが小さいほど、全部を 1 匹にまとめる手順しか通らず、最少解が少なくなる。
 */
export function candidate(wi: number, trial: number): Cand | null {
  const cfg = WORLDS[wi]!;
  const rng = mulberry32(seedOf(wi, trial));
  const { rows, cols } = cfg;
  const n = rows * cols;
  const ri = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));
  let init = new Uint8Array(n);
  let spawns: Spawn[] = [];
  let target = 0;
  let found = false;
  for (let attempt = 0; attempt < (cfg.exact ? 20000 : 1500) && !found; attempt++) {
    // 初期配置（質量が範囲に入るまで引き直す）
    init = new Uint8Array(n);
    const nInit = ri(cfg.init[0], cfg.init[1]);
    if (cfg.initBinary) {
      const M = ri(cfg.initMass[0], cfg.initMass[1]);
      const pieces: number[] = [];
      for (let t = 8; t >= 1; t--) if (M & (1 << (t - 1))) pieces.push(t);
      while (pieces.length < nInit) {
        const idx = pieces.map((t, i) => (t > 1 ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = idx[ri(0, idx.length - 1)]!;
        const t = pieces[i]!;
        pieces.splice(i, 1, t - 1, t - 1);
      }
      for (const t of pieces) {
        let c = ri(0, n - 1);
        while (init[c]) c = (c + 1) % n;
        init[c] = t;
      }
    } else {
      const wsum = cfg.initW.reduce((x, y) => x + y, 0);
      for (let k = 0; k < nInit; k++) {
        let c = ri(0, n - 1);
        while (init[c]) c = (c + 1) % n;
        let r = rng() * wsum;
        let t = 1;
        while (t < cfg.initW.length && r >= cfg.initW[t - 1]!) r -= cfg.initW[t++ - 1]!;
        init[c] = t;
      }
    }
    const im = massOf(init);
    if (im < cfg.initMass[0] || im > cfg.initMass[1]) {
      W_('p:initMass');
      continue;
    }
    const initMax = maxTier(init);
    // 手筋
    let planLen = ri(cfg.plan[0], cfg.plan[1]);
    // 出現の段階をあらかじめ決める（guided）: 出現の質量の合計 = 目標の質量 + 余り - 初期の質量 になるように
    let forced: number[] | null = null;
    if (cfg.exact) {
      const T0 = ri(cfg.targets[0], cfg.targets[1]);
      const R = 2 ** (T0 - 1) + ri(0, process.env.SLACK ? Number(process.env.SLACK) : cfg.maxSlack) - im;
      const cnt = planLen - 1;
      const maxM = 2 ** (cfg.spawnCap - 1);
      if (T0 <= initMax || R < cnt || R > cnt * maxM) {
        W_('p:forced');
        continue;
      }
      forced = composeTiers(cnt, R, cfg.spawnCap, rng);
      if (!forced) {
        W_('p:forced');
        continue;
      }
    }
    spawns = [];
    const poolT = forced ? forced.slice() : null;
    let b = init.slice();
    for (let m = 0; m < planLen; m++) {
      const ds = validDirs({ rows, cols }, b);
      if (!ds.length) {
        W_('p:dead');
        break;
      }
      let d: Dir = ds[Math.floor(rng() * ds.length)] as Dir;
      if (rng() < 0.8) {
        // どうぶつの数がいちばん減る向き（同点はでたらめ）
        let bestN = 99;
        for (const dd of ds) {
          const cnt = slide(b, rows, cols, dd).board.reduce((x, v) => x + (v ? 1 : 0), 0) + rng() * 0.5;
          if (cnt < bestN) {
            bestN = cnt;
            d = dd;
          }
        }
      }
      const s = slide(b, rows, cols, d);
      const present: number[] = [];
      for (const v of s.board) if (v) present.push(v);
      let tier: number;
      if (poolT) {
        // 決めた出現の段階の残りから、盤にいる段階に合うものを（mimic の確率で）選ぶ
        const idxs = poolT.map((t, i) => (present.includes(t) ? i : -1)).filter((i) => i >= 0);
        const i = idxs.length && rng() < cfg.mimic ? idxs[Math.floor(rng() * idxs.length)]! : Math.floor(rng() * poolT.length);
        tier = poolT.splice(i, 1)[0] ?? 1;
      } else {
        if (present.length && rng() < cfg.mimic) tier = present[Math.floor(rng() * present.length)]!;
        else tier = ri(1, cfg.spawnCap);
        tier = Math.max(1, Math.min(tier, cfg.spawnCap));
      }
      let sp: Spawn = [tier, ri(0, n - 1)];
      if (poolT && rng() < cfg.look) {
        // 出現マスを、次の 1 手でどうぶつの数がいちばん減るところにする（同点・ゆらぎはでたらめ）
        let bestV = Infinity;
        for (let c2 = 0; c2 < n; c2++) {
          if (s.board[c2]) continue;
          const b2 = s.board.slice();
          b2[c2] = tier;
          let bestCnt = 99;
          for (const dd of [0, 1, 2, 3] as Dir[]) {
            const r2 = slide(b2, rows, cols, dd);
            if (!r2.changed) continue;
            let cnt = 0;
            for (const v of r2.board) if (v) cnt++;
            if (cnt < bestCnt) bestCnt = cnt;
          }
          const v = bestCnt + rng() * 2.5;
          if (v < bestV) {
            bestV = v;
            sp = [tier, c2];
          }
        }
      }
      spawns.push(sp);
      b = s.board.slice();
      placeSpawn(b, sp);
      // ぎりぎり判定: この手で作れた最大の段階 T について、盤の質量 - 2^(T-1) が小さいか
      const T = maxTier(s.board);
      if (process.env.DBG && m + 1 === planLen) W_(`end:T${T}/slack${massOf(s.board) - 2 ** (T - 1)}`);
      if (m + 1 >= cfg.par[0] && m + 1 <= cfg.par[1] && T > initMax && T >= cfg.targets[0] && T <= cfg.targets[1] && !hasTier(init, T)) {
        const slack = massOf(s.board) - 2 ** (T - 1);
        if (slack > cfg.maxSlack) W_('p:slack');
        if (slack <= cfg.maxSlack) {
          target = T;
          spawns.length = m + 1;
          found = true;
          break;
        }
      }
    }
  }
  if (!found) return W_('noPlan');
  const hi = cfg.par[1];
  const bestAt = spawns.length;
  spawns.length = Math.min(bestAt, hi);
  while (spawns.length < hi) spawns.push([ri(1, cfg.spawnCap), ri(0, n - 1)]);
  const lvOf = (sp: Spawn[]) => ({ rows, cols, spawns: sp, target });
  let cur = solve(lvOf(spawns), init, 0, hi, 1_500_000, cfg.maxNodes * 2);
  if (cur.par < 0) return W_('unsolvable');
  // 山登り（質量を変えない変更だけ）: 出現マスをかえる・2 つの出現の段階を入れかえる・初期の 1 匹を動かす
  const c0 = cur.count;
  let itDone = 0;
  let stale = 0;
  let spent = cur.nodes; // 山登りに使う探索の量の上限（時間でなく数で切る。同じシードなら同じ結果になる）
  for (let it = 0; it < cfg.iters && stale < cfg.stale && spent < cfg.maxNodes * cfg.budget; it++) {
    if (cur.par >= cfg.par[0] && cur.count <= Math.min(cfg.maxCount, 8) && cur.nodes <= cfg.maxNodes) break; // 山登りは最少解 8 個以下になるまで（採用の上限はそれより緩い）
    itDone++;
    const sp2 = spawns.map((x) => [x[0], x[1]] as Spawn);
    const init2 = init.slice();
    const kind = ri(0, 9);
    if (kind < 5) {
      const i = ri(0, hi - 1);
      sp2[i] = [sp2[i]![0], ri(0, n - 1)];
    } else if (kind < 8) {
      const i = ri(0, hi - 1);
      const j = ri(0, hi - 1);
      const ti = sp2[i]![0];
      sp2[i] = [sp2[j]![0], sp2[i]![1]];
      sp2[j] = [ti, sp2[j]![1]];
    } else {
      const from = ri(0, n - 1);
      const to = ri(0, n - 1);
      if (!init2[from] || init2[to]) continue;
      init2[to] = init2[from]!;
      init2[from] = 0;
    }
    const s2 = solve(lvOf(sp2), init2, 0, Math.min(hi, cur.par + 1), 1_500_000, cfg.maxNodes * 2);
    spent += s2.nodes;
    if (s2.par < 0 || s2.capped) {
      stale++;
      continue;
    }
    if (s2.par > cur.par || (s2.par === cur.par && s2.count <= cur.count)) {
      if (s2.par > cur.par || s2.count < cur.count) stale = 0;
      else stale++;
      cur = s2;
      for (let i = 0; i < hi; i++) spawns[i] = sp2[i]!;
      init.set(init2);
    }
  }
  if (process.env.DBG) console.log('hill', c0, '->', cur.count, 'par', cur.par, 'iters', itDone, 'spent', spent);
  const sol = cur;
  if (stats) {
    stats[String(sol.par)] = (stats[String(sol.par)] ?? 0) + 1;
    if (sol.par >= cfg.par[0]) console.log('par', sol.par, 'count', sol.count, 'nodes', sol.nodes);
  }
  if (sol.par < cfg.par[0] || sol.par > cfg.par[1]) return W_('par' + (sol.par < cfg.par[0] ? 'Low' : 'High'));
  if (sol.count > cfg.maxCount) return W_(process.env.DBG ? 'count' + Math.min(sol.count, 99) + 'p' + sol.par : 'count');
  if (sol.nodes > cfg.maxNodes) return W_('nodes');
  const par = sol.par;
  const limit = par + LIMIT_EXTRA;
  while (spawns.length < limit) spawns.push([ri(1, cfg.spawnCap), ri(0, n - 1)]);
  spawns.length = limit;
  const level = { rows, cols, init: formatInit(init, rows, cols), spawns, target, par, limit, sol: sol.sol };
  const theme = themeValue(cfg.theme, { rows, cols, spawns, target, limit }, init, sol.sol, par);
  if (theme < (process.env.THEMEMIN ? Number(process.env.THEMEMIN) : cfg.themeGen)) return W_('theme');
  const rate = randomRate({ rows, cols, spawns, target, limit }, init, mulberry32(seedOf(wi, trial) ^ 0x5eed), RATE_TRIALS);
  return { level, nodes: sol.nodes, count: sol.count, rate, score: scoreOf(par, sol.nodes, rate), trial, theme };
}

export interface BuiltLevel extends LevelDef {
  world: number;
  trial: number;
  nodes: number;
  count: number;
  rate: number;
  score: number;
  theme: number;
}

const POOL = 400;
const MAX_TRIALS = 200000;

/** 候補の集め直し（試行番号を 0 から順に。同じ入力なら同じ結果）。見つかるたびに jsonl へ書き足す（途中で止めても残る）。 */
export function buildPool(wi: number, outFile?: string, deadlineMs = Infinity, resume: Cand[] = [], shard = 0, shards = 1): Cand[] {
  const pool: Cand[] = [...resume];
  const seen = new Set<string>(resume.map((c) => JSON.stringify([c.level.init, c.level.spawns.slice(0, c.level.par), c.level.target])));
  const t0 = Date.now();
  for (let t = resume.length ? resume[resume.length - 1]!.trial + shards : shard; t < MAX_TRIALS && pool.length < POOL && Date.now() - t0 < deadlineMs; t += shards) {
    const c = candidate(wi, t);
    if (!c) continue;
    const key = JSON.stringify([c.level.init, c.level.spawns.slice(0, c.level.par), c.level.target]);
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push(c);
    if (outFile) appendFileSync(outFile, JSON.stringify(c) + '\n');
  }
  return pool;
}

/**
 * 前のワールドより難しい面だけから、par を下限→上限へ散らしつつ、難度が易しい→難しい順に 5 つ選ぶ。
 * 最少解の数が少ない候補から使い、足りなければ上限を段階的にゆるめる（採った上限を返す）。
 */
export function pick(wi: number, pool: Cand[], prevScore: number): { levels: BuiltLevel[]; countCap: number } {
  const cfg = WORLDS[wi]!;
  for (const countCap of [10, 12, 16, 20, 30, 40, 50, 60]) {
    if (countCap > cfg.maxCount && countCap !== 10) break;
    const ok = pool.filter((c) => c.score > prevScore && c.count <= countCap && c.theme >= cfg.themeMin).sort((a, b) => a.score - b.score);
    if (ok.length < PER_WORLD) continue;
    const picked: Cand[] = [];
    let failed = false;
    for (let k = 0; k < PER_WORLD && !failed; k++) {
      const want = cfg.par[0] + ((cfg.par[1] - cfg.par[0]) * k) / (PER_WORLD - 1);
      const last = picked.length ? picked[picked.length - 1]!.score : -Infinity;
      // 残りの枠が足りなくなる候補は選ばない
      const rest = PER_WORLD - 1 - k;
      const cands = ok.filter((c, i) => c.score > last && !picked.includes(c) && ok.length - 1 - i >= rest);
      if (!cands.length) {
        failed = true;
        break;
      }
      cands.sort((a, b) => Math.abs(a.level.par - want) - Math.abs(b.level.par - want) || a.count - b.count || a.score - b.score);
      picked.push(cands[0]!);
    }
    if (failed) continue;
    return {
      countCap,
      levels: picked.map((c, k) => ({
        id: `${wi + 1}-${k + 1}`,
        ...c.level,
        world: wi,
        trial: c.trial,
        nodes: c.nodes,
        count: c.count,
        rate: c.rate,
        score: c.score,
        theme: c.theme,
      })),
    };
  }
  throw new Error(`W${wi + 1}: 候補が足りない（${pool.length} 個）`);
}

if (process.argv[1]?.endsWith('gen-levels.ts')) {
  if (stats) process.on('exit', () => console.error(JSON.stringify(stats)));
  const rp = process.argv.indexOf('--repro');
  if (rp >= 0) {
    const c = candidate(Number(process.argv[rp + 1]) - 1, Number(process.argv[rp + 2]));
    console.log(JSON.stringify(c));
    process.exit(0);
  }
  const arg = process.argv.indexOf('--pool');
  const shardOf = process.argv.indexOf('--shard') >= 0 ? Number(process.argv[process.argv.indexOf('--shard') + 1]) : 0;
  const shardsN = process.argv.indexOf('--shards') >= 0 ? Number(process.argv[process.argv.indexOf('--shards') + 1]) : 1;
  const poolFile = (wi: number, sh = shardOf): string => new URL(`./pool-${wi + 1}${sh ? '-' + sh : ''}.tmp.jsonl`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  if (arg >= 0) {
    // 子プロセス: 1 ワールドの候補を集めて jsonl へ（制限時間つき。--minutes N）
    const wi = Number(process.argv[arg + 1]) - 1;
    const mi = process.argv.indexOf('--minutes');
    const mins = mi >= 0 ? Number(process.argv[mi + 1]) : Infinity;
    const old = process.argv.includes('--resume') && existsSync(poolFile(wi)) ? readFileSync(poolFile(wi), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Cand) : [];
    if (!old.length) writeFileSync(poolFile(wi), '');
    const got = buildPool(wi, poolFile(wi), mins * 60_000, old, shardOf, shardsN);
    console.error(`W${wi + 1} 候補 ${got.length} 理由 ${JSON.stringify(why)}`);
  } else {
    // 集めた候補（pool-N.tmp.jsonl）から選んで src/levels.json を書く。候補集めは --collect で並列に走らせる
    if (process.argv.includes('--collect')) {
      const { execFile } = await import('node:child_process');
      const mi = process.argv.indexOf('--minutes');
      const mins = mi >= 0 ? process.argv[mi + 1]! : '15';
      await Promise.all(
        WORLDS.map(
          (_, wi) =>
            new Promise<void>((res, rej) =>
              execFile(process.execPath, ['--experimental-strip-types', '--no-warnings', process.argv[1]!, '--pool', String(wi + 1), '--minutes', mins], (e) => (e ? rej(e) : res())),
            ),
        ),
      );
    }
    const readPool = (wi: number): Cand[] => {
      const out: Cand[] = [];
      const seen = new Set<string>();
      for (let sh = 0; sh < 64; sh++) {
        const f = poolFile(wi, sh);
        if (!existsSync(f)) continue;
        for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
          const c = JSON.parse(l) as Cand;
          const key = JSON.stringify([c.level.init, c.level.spawns.slice(0, c.level.par), c.level.target]);
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(c);
        }
      }
      return out;
    };
    let prev = -Infinity;
    const out: { name: string; question: string; countCap: number; levels: BuiltLevel[] }[] = [];
    for (let wi = 0; wi < WORLDS.length; wi++) {
      const pool = readPool(wi);
      const { levels, countCap } = pick(wi, pool, prev);
      prev = levels[levels.length - 1]!.score;
      console.error(`W${wi + 1} ${WORLDS[wi]!.name}: 候補 ${pool.length}（最少解の上限 ${countCap}）par ${levels.map((l) => l.par).join(',')} 最少解 ${levels.map((l) => l.count).join(',')} 問い ${levels.map((l) => l.theme.toFixed(2)).join(',')} score ${levels.map((l) => l.score.toFixed(1)).join(',')}`);
      out.push({ name: WORLDS[wi]!.name, question: WORLDS[wi]!.question, countCap, levels });
    }
    writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
  }
}
