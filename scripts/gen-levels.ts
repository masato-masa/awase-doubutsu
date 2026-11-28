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
  rows: number;
  cols: number;
  /** 初期のどうぶつの数 */
  init: [number, number];
  /** 初期に出る最大の段階 */
  initTier: number;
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
  /** 目標にできる最小の段階 */
  minTarget: number;
  /** 目標を作ったときの余りの質量の上限（小さいほど、ぎりぎりの面） */
  maxSlack: number;
  /** 山登りの回数 */
  iters: number;
}

export const PER_WORLD = 5;
export const WORLDS: WorldCfg[] = [
  { name: 'もりの いりぐち', rows: 3, cols: 3, init: [2, 4], initTier: 2, plan: [3, 6], par: [3, 4], maxCount: 6, maxNodes: 4000, mimic: 0.8, spawnCap: 2, minTarget: 3, iters: 120, maxSlack: 3 },
  { name: 'はたけ', rows: 4, cols: 3, init: [3, 5], initTier: 2, plan: [4, 7], par: [4, 6], maxCount: 6, maxNodes: 8000, mimic: 0.75, spawnCap: 2, minTarget: 3, iters: 120, maxSlack: 3 },
  { name: 'かわべ', rows: 4, cols: 4, init: [3, 5], initTier: 3, plan: [5, 8], par: [5, 7], maxCount: 8, maxNodes: 40000, mimic: 0.7, spawnCap: 2, minTarget: 3, iters: 120, maxSlack: 3 },
  { name: 'ひろば', rows: 4, cols: 4, init: [4, 6], initTier: 3, plan: [7, 10], par: [7, 9], maxCount: 14, maxNodes: 60000, mimic: 0.65, spawnCap: 2, minTarget: 4, iters: 120, maxSlack: 3 },
  { name: 'おか', rows: 4, cols: 4, init: [4, 6], initTier: 3, plan: [8, 11], par: [8, 10], maxCount: 24, maxNodes: 80000, mimic: 0.6, spawnCap: 2, minTarget: 4, iters: 120, maxSlack: 3 },
  { name: 'やま', rows: 4, cols: 4, init: [4, 7], initTier: 4, plan: [9, 13], par: [10, 11], maxCount: 40, maxNodes: 120000, mimic: 0.6, spawnCap: 3, minTarget: 5, iters: 60, maxSlack: 3 },
  { name: 'さばく', rows: 4, cols: 4, init: [6, 9], initTier: 4, plan: [9, 13], par: [10, 11], maxCount: 400, maxNodes: 160000, mimic: 0.55, spawnCap: 2, minTarget: 5, iters: 300, maxSlack: 10 },
  { name: 'サバンナ', rows: 4, cols: 4, init: [7, 10], initTier: 4, plan: [10, 14], par: [11, 12], maxCount: 600, maxNodes: 200000, mimic: 0.55, spawnCap: 2, minTarget: 5, iters: 300, maxSlack: 10 },
];

export interface Cand {
  level: Omit<LevelDef, 'id'>;
  /** 難度の指標 */
  nodes: number;
  count: number;
  rate: number;
  score: number;
  trial: number;
}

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
  for (let attempt = 0; attempt < 400 && !found; attempt++) {
    // 初期配置
    init = new Uint8Array(n);
    const nInit = ri(cfg.init[0], cfg.init[1]);
    for (let k = 0; k < nInit; k++) {
      let c = ri(0, n - 1);
      while (init[c]) c = (c + 1) % n;
      const r = rng();
      init[c] = Math.min(cfg.initTier, r < 0.55 ? 1 : r < 0.85 ? 2 : r < 0.95 ? 3 : 4);
    }
    const initMax = maxTier(init);
    // 手筋
    const planLen = ri(cfg.plan[0], cfg.plan[1]);
    spawns = [];
    let b = init.slice();
    for (let m = 0; m < planLen; m++) {
      const ds = validDirs({ rows, cols }, b);
      if (!ds.length) break;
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
      if (present.length && rng() < cfg.mimic) tier = present[Math.floor(rng() * present.length)]!;
      else tier = ri(1, cfg.spawnCap);
      tier = Math.max(1, Math.min(tier, cfg.spawnCap));
      const sp: Spawn = [tier, ri(0, n - 1)];
      spawns.push(sp);
      b = s.board.slice();
      placeSpawn(b, sp);
      // ぎりぎり判定: この手で作れた最大の段階 T について、盤の質量 - 2^(T-1) が小さいか
      const T = maxTier(s.board);
      if (m + 1 >= cfg.par[0] && T > initMax && T >= cfg.minTarget && !hasTier(init, T)) {
        const slack = massOf(s.board) - 2 ** (T - 1);
        if (slack <= cfg.maxSlack) {
          target = T;
          spawns.length = m + 1;
          found = true;
          break;
        }
      }
    }
  }
  if (!found) return null;
  const hi = cfg.par[1];
  const bestAt = spawns.length;
  if (bestAt > hi + 2) return null;
  spawns.length = Math.min(bestAt, hi);
  while (spawns.length < hi) spawns.push([ri(1, cfg.spawnCap), ri(0, n - 1)]);
  const lvOf = (sp: Spawn[]) => ({ rows, cols, spawns: sp, target });
  let cur = solve(lvOf(spawns), init, 0, hi, 40_000);
  if (cur.par < 0) return null;
  // 山登り（質量を変えない変更だけ）: 出現マスをかえる・2 つの出現の段階を入れかえる・初期の 1 匹を動かす
  for (let it = 0; it < cfg.iters; it++) {
    if (cur.par >= cfg.par[0] && cur.count <= cfg.maxCount && cur.nodes <= cfg.maxNodes) break;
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
    const s2 = solve(lvOf(sp2), init2, 0, hi, 40_000);
    if (s2.par < 0 || s2.capped) continue;
    if (s2.par > cur.par || (s2.par === cur.par && s2.count <= cur.count)) {
      cur = s2;
      for (let i = 0; i < hi; i++) spawns[i] = sp2[i]!;
      init.set(init2);
    }
  }
  const sol = cur;
  if (stats) {
    stats[String(sol.par)] = (stats[String(sol.par)] ?? 0) + 1;
    if (sol.par >= cfg.par[0]) console.log('par', sol.par, 'count', sol.count, 'nodes', sol.nodes);
  }
  if (sol.par < cfg.par[0] || sol.par > cfg.par[1]) return null;
  if (sol.count > cfg.maxCount || sol.nodes > cfg.maxNodes) return null;
  const par = sol.par;
  const limit = par + LIMIT_EXTRA;
  while (spawns.length < limit) spawns.push([ri(1, cfg.spawnCap), ri(0, n - 1)]);
  spawns.length = limit;
  const level = { rows, cols, init: formatInit(init, rows, cols), spawns, target, par, limit, sol: sol.sol };
  const rate = randomRate({ rows, cols, spawns, target, limit }, init, mulberry32(seedOf(wi, trial) ^ 0x5eed), RATE_TRIALS);
  return { level, nodes: sol.nodes, count: sol.count, rate, score: scoreOf(par, sol.nodes, rate), trial };
}

export interface BuiltLevel extends LevelDef {
  world: number;
  trial: number;
  nodes: number;
  count: number;
  rate: number;
  score: number;
}

const POOL = 30;
const MAX_TRIALS = 20000;

/** 候補の集め直し（試行番号を 0 から順に。同じ入力なら同じ結果）。見つかるたびに jsonl へ書き足す（途中で止めても残る）。 */
export function buildPool(wi: number, outFile?: string, deadlineMs = Infinity, resume: Cand[] = []): Cand[] {
  const pool: Cand[] = [...resume];
  const seen = new Set<string>(resume.map((c) => JSON.stringify([c.level.init, c.level.spawns.slice(0, c.level.par), c.level.target])));
  const t0 = Date.now();
  for (let t = resume.length ? resume[resume.length - 1]!.trial + 1 : 0; t < MAX_TRIALS && pool.length < POOL && Date.now() - t0 < deadlineMs; t++) {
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

/** 前のワールドより難しい面だけから、par を下限→上限へ散らしつつ、難度が易しい→難しい順に 5 つ選ぶ。 */
export function pick(wi: number, pool: Cand[], prevScore: number): BuiltLevel[] {
  const cfg = WORLDS[wi]!;
  const ok = pool.filter((c) => c.score > prevScore).sort((a, b) => a.score - b.score);
  if (ok.length < PER_WORLD) throw new Error(`W${wi + 1}: 候補が足りない（${ok.length}/${pool.length}）`);
  const picked: Cand[] = [];
  for (let k = 0; k < PER_WORLD; k++) {
    const want = cfg.par[0] + ((cfg.par[1] - cfg.par[0]) * k) / (PER_WORLD - 1);
    const last = picked.length ? picked[picked.length - 1]!.score : -Infinity;
    // 残りの枠が足りなくなる候補は選ばない
    const rest = PER_WORLD - 1 - k;
    const cands = ok.filter((c, i) => c.score > last && !picked.includes(c) && ok.length - 1 - i >= rest);
    cands.sort((a, b) => Math.abs(a.level.par - want) - Math.abs(b.level.par - want) || a.score - b.score);
    picked.push(cands[0]!);
  }
  return picked.map((c, k) => ({
    id: `${wi + 1}-${k + 1}`,
    ...c.level,
    world: wi,
    trial: c.trial,
    nodes: c.nodes,
    count: c.count,
    rate: c.rate,
    score: c.score,
  }));
}

/** 4×4 の後半（W4〜W8 の候補をまとめて）から、難度の値が低い→高いへ均等に n 面選ぶ。値は厳密に増える。 */
export function pickSpread(pool: Cand[], prevScore: number, n: number): Cand[] {
  const ok = pool.filter((c) => c.score > prevScore).sort((a, b) => a.score - b.score);
  if (ok.length < n) throw new Error(`候補が足りない（${ok.length}/${n}）`);
  const picked: Cand[] = [];
  let from = 0;
  for (let k = 0; k < n; k++) {
    let i = Math.max(from, Math.round((k * (ok.length - 1)) / (n - 1)));
    while (i < ok.length && picked.length && ok[i]!.score <= picked[picked.length - 1]!.score) i++;
    if (i >= ok.length || ok.length - i < n - k) throw new Error('候補が足りない（単調に並べられない）');
    picked.push(ok[i]!);
    from = i + 1;
  }
  return picked;
}

const toBuilt = (c: Cand, wi: number, k: number, srcWorld: number): BuiltLevel => ({
  id: `${wi + 1}-${k + 1}`,
  ...c.level,
  world: srcWorld,
  trial: c.trial,
  nodes: c.nodes,
  count: c.count,
  rate: c.rate,
  score: c.score,
});

if (process.argv[1]?.endsWith('gen-levels.ts')) {
  if (stats) process.on('exit', () => console.error(JSON.stringify(stats)));
  const arg = process.argv.indexOf('--pool');
  const poolFile = (wi: number): string => new URL(`./pool-${wi + 1}.tmp.jsonl`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  if (arg >= 0) {
    // 子プロセス: 1 ワールドの候補を集めて jsonl へ（制限時間つき。--minutes N）
    const wi = Number(process.argv[arg + 1]) - 1;
    const mi = process.argv.indexOf('--minutes');
    const mins = mi >= 0 ? Number(process.argv[mi + 1]) : Infinity;
    const old = process.argv.includes('--resume') && existsSync(poolFile(wi)) ? readFileSync(poolFile(wi), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Cand) : [];
    if (!old.length) writeFileSync(poolFile(wi), '');
    buildPool(wi, poolFile(wi), mins * 60_000, old);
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
    const pools = WORLDS.map((_, wi) =>
      existsSync(poolFile(wi))
        ? readFileSync(poolFile(wi), 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l) as Cand)
        : [],
    );
    let prev = -Infinity;
    const out: { name: string; levels: BuiltLevel[] }[] = [];
    const LATE = 3; // W4 以降の 4×4 は、候補をまとめて難度順に 5 ワールドへ割る
    for (let wi = 0; wi < LATE; wi++) {
      console.error(`W${wi + 1} 候補 ${pools[wi]!.length}`);
      const ls = pick(wi, pools[wi]!, prev);
      prev = ls[ls.length - 1]!.score;
      out.push({ name: WORLDS[wi]!.name, levels: ls });
    }
    const late = pools.slice(LATE).flatMap((p, k) => p.map((c) => ({ ...c, src: k + LATE })));
    console.error(`W4〜W8 候補 ${late.length}`);
    const picked = pickSpread(late, prev, (WORLDS.length - LATE) * PER_WORLD) as (Cand & { src: number })[];
    for (let w = LATE; w < WORLDS.length; w++) {
      const ls = picked.slice((w - LATE) * PER_WORLD, (w - LATE + 1) * PER_WORLD).map((c, k) => toBuilt(c, w, k, c.src));
      out.push({ name: WORLDS[w]!.name, levels: ls });
    }
    out.forEach((w, wi) =>
      console.error(`W${wi + 1} ${w.name}: par ${w.levels.map((l) => l.par).join(',')} 最少解 ${w.levels.map((l) => l.count).join(',')} score ${w.levels.map((l) => l.score.toFixed(1)).join(',')}`),
    );
    writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
  }
}
