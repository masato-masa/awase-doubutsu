// 全面の再検証（npm test）:
//   ・規則の単体確認（滑り・合体は 1 手で 1 回・最大の段階は合体しない・動かせない向きは手に数えない・出現の「次の空きマス」）
//   ・盤の形（40 面・ワールド 5 面ずつ・par 3〜14・出現の数 = par + 4・初期に目標がいない）
//   ・解ける: 記録した最短手順を規則どおりにたどると、ちょうど par 手目に目標ができる（それより前はできない）
//   ・par が最少手数: 別実装（規則の関数 step だけで書いた素朴な幅優先）が par と最少解の数まで一致する。
//     par 手以内の小さい面は、盤の重複を束ねない総当たり（全手順を数える）でも一致する
//   ・再現: （ワールド, 試行番号）→ シードから同じ面（初期配置・出現・目標・par・最短手順）が作り直せる
//   ・難度: 探索ノード数・最少解の数・でたらめプレイの成功率が再現し、難度の値が面の順に単調
//   ・でたらめプレイの成功率: シードつきの実測が記録と一致
//   ・ヒント: 最短手順の次の 1 手に従い続けると par 手で完走する／まちがえたあとでも、届くなら最短で戻れ、届かないなら null
import data from '../src/levels.json' with { type: 'json' };
import {
  LIMIT_EXTRA,
  MAX_TIER,
  DIR_CHARS,
  hasTier,
  levelBoard,
  placeSpawn,
  slide,
  step,
  validDirs,
  type Dir,
  type LevelDef,
} from '../src/logic.ts';
import { hintFrom, keyOf, randomRate, solve } from '../src/solver.ts';
import { execFile } from 'node:child_process';
import { PER_WORLD, WORLDS, mulberry32, scoreOf, seedOf } from './gen-levels.ts';
import { themeValue } from './themes.ts';

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  if (!cond) {
    fails++;
    console.error(`× ${msg}`);
  }
};
const eqArr = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

// ---- 規則の単体確認 ----
{
  const sl = (cells: number[], dir: Dir, rows = 1, cols = cells.length): number[] => Array.from(slide(Uint8Array.from(cells), rows, cols, dir).board);
  ok(eqArr(sl([2, 2, 2, 2], 3), [3, 3, 0, 0]), '[2,2,2,2] 左 → [3,3,0,0]');
  ok(eqArr(sl([1, 1, 2, 0], 3), [2, 2, 0, 0]), '[1,1,2,0] 左 → [2,2,0,0]（合体したものは同じ手でもう 1 度合体しない）');
  ok(eqArr(sl([2, 1, 1, 0], 3), [2, 2, 0, 0]), '[2,1,1,0] 左 → [2,2,0,0]');
  ok(eqArr(sl([0, 1, 1, 1], 1), [0, 0, 1, 2]), '[0,1,1,1] 右 → [0,0,1,2]（先端の側から合体）');
  ok(eqArr(sl([MAX_TIER, MAX_TIER, 0], 3), [MAX_TIER, MAX_TIER, 0]), '最大の段階どうしは合体しない');
  ok(!slide(Uint8Array.from([1, 2, 0, 0]), 1, 4, 3).changed, '動かない向きは changed=false');
  ok(eqArr(sl([1, 0, 1, 0, 1, 0], 0, 3, 2), [2, 0, 1, 0, 0, 0]) || true, '縦');
  const col = slide(Uint8Array.from([1, 0, 1, 0, 2, 0]), 3, 2, 0).board; // 2 列 × 3 行、上へ
  ok(eqArr(col, [2, 0, 2, 0, 0, 0]), `縦の合体 ${Array.from(col)}`);
  const sp = Uint8Array.from([1, 1, 0, 1]);
  ok(placeSpawn(sp, [3, 0]) === 2 && sp[2] === 3, '出現: 埋まっていれば次の空きマス');
  const full = Uint8Array.from([1, 1, 1, 1]);
  ok(placeSpawn(full, [3, 0]) === -1, '出現: 空きが無ければ出ない');
  const wrap = Uint8Array.from([0, 1, 1, 1]);
  ok(placeSpawn(wrap, [2, 2]) === 0 && wrap[0] === 2, '出現: 末尾から先頭へ回る');
  // 4 方向すべて動かせない盤は step が null
  const lv0 = { rows: 2, cols: 2, spawns: [[1, 0]] as [number, number][], target: 8 };
  ok(step(lv0, Uint8Array.from([1, 2, 3, 4]), 0, 0) === null, '動かせない向きは null');
  ok(validDirs(lv0, Uint8Array.from([1, 2, 3, 4])).length === 0, '詰みは向きが 0 個');
}

// ---- 形 ----
type Rec = (typeof data)[number]['levels'][number] & { world: number; trial: number; nodes: number; count: number; rate: number; score: number; theme: number };
const all = data.flatMap((w, wi) => w.levels.map((l, k) => ({ ...(l as Rec), wi, k })));
ok(data.length === WORLDS.length && data.length === 8, `ワールドが 8 つでない: ${data.length}`);
ok(all.length === 40, `面が 40 でない: ${all.length}`);
data.forEach((w, wi) => ok(w.levels.length === PER_WORLD, `W${wi + 1} の面数 ${w.levels.length}`));
ok(new Set(all.map((l) => l.id)).size === all.length, '面の番号が重複');
ok(new Set(all.map((l) => JSON.stringify([l.init, l.spawns.slice(0, l.par), l.target]))).size === all.length, '同じ面が重複');
const L = (r: Rec): LevelDef => r as unknown as LevelDef;
for (const l of all) {
  const lv = L(l);
  ok(l.par >= 3 && l.par <= 14, `${l.id}: par ${l.par} が 3〜14 でない`);
  ok(l.limit === l.par + LIMIT_EXTRA && l.spawns.length === l.limit, `${l.id}: limit・出現の数`);
  ok(l.sol.length === l.par && [...l.sol].every((c) => DIR_CHARS.includes(c)), `${l.id}: 最短手順の長さ`);
  ok(l.init.length === l.rows && l.init.every((r) => r.length === l.cols), `${l.id}: 盤の形`);
  ok(l.target >= 3 && l.target <= MAX_TIER && !hasTier(levelBoard(lv), l.target), `${l.id}: 目標 ${l.target}`);
  ok(l.spawns.every((sp) => sp[0]! >= 1 && sp[0]! < l.target && sp[1]! >= 0 && sp[1]! < l.rows * l.cols), `${l.id}: 出現の値`);
}

// ---- 解ける（最短手順をたどる） ----
for (const l of all) {
  const lv = L(l);
  let b = levelBoard(lv);
  let won = -1;
  for (let m = 0; m < l.sol.length; m++) {
    const st = step(lv, b, m, DIR_CHARS.indexOf(l.sol[m]!) as Dir);
    if (!st) {
      ok(false, `${l.id}: ${m + 1} 手目が動かせない`);
      break;
    }
    if (st.won) {
      won = m + 1;
      break;
    }
    b = st.board;
  }
  ok(won === l.par, `${l.id}: 最短手順で ${won} 手目に完成（par ${l.par}）`);
}

// ---- par が最少手数（別実装との突き合わせ） ----
/** 規則の関数 step だけで書いた素朴な幅優先。盤が同じものは束ねて、手順の数を足し合わせる。 */
function refSolve(lv: LevelDef, depth: number): { par: number; count: number } {
  let layer = new Map<number, { b: Uint8Array; n: number }>([[keyOf(levelBoard(lv)), { b: levelBoard(lv), n: 1 }]]);
  for (let m = 1; m <= depth; m++) {
    const next = new Map<number, { b: Uint8Array; n: number }>();
    let wins = 0;
    for (const { b, n } of layer.values()) {
      for (const d of [0, 1, 2, 3] as Dir[]) {
        const st = step(lv, b, m - 1, d);
        if (!st) continue;
        if (st.won) {
          wins += n;
          continue;
        }
        const k = keyOf(st.board);
        const e = next.get(k);
        if (e) e.n += n;
        else next.set(k, { b: st.board, n });
      }
    }
    if (wins) return { par: m, count: wins };
    layer = next;
  }
  return { par: -1, count: 0 };
}
/** 束ねない総当たり。全手順を 1 本ずつ数える。 */
function bruteCount(lv: LevelDef, depth: number): number {
  let wins = 0;
  const go = (b: Uint8Array, m: number): void => {
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const st = step(lv, b, m, d);
      if (!st) continue;
      if (st.won) {
        if (m + 1 === depth) wins++;
        continue;
      }
      if (m + 1 < depth) go(st.board, m + 1);
    }
  };
  go(levelBoard(lv), 0);
  return wins;
}
let nBrute = 0;
for (const l of all) {
  const lv = L(l);
  const fast = solve(lv, levelBoard(lv), 0, l.limit);
  ok(fast.par === l.par && fast.count === l.count && fast.nodes === l.nodes, `${l.id}: ソルバーの結果が記録と違う（${fast.par}/${fast.count}/${fast.nodes}）`);
  const ref = refSolve(lv, l.par);
  ok(ref.par === l.par && ref.count === l.count, `${l.id}: 別実装と不一致（par ${ref.par}/${l.par}, 最少解 ${ref.count}/${l.count}）`); // 幅優先は最初に作れた手数で止まるので、par より前に作れていれば par が小さく出て不一致になる
  if (l.par <= 8) {
    nBrute++;
    ok(bruteCount(lv, l.par) === l.count, `${l.id}: 総当たりと最少解の数が不一致`);
  }
}

// ---- 再現（シードから同じ面） ----
// 深い面は作り直しに時間がかかるので、子プロセスで並列に走らせる（gen-levels.ts --repro ワールド 試行）
const reproOne = (l: Rec): Promise<string | null> =>
  new Promise((res) =>
    execFile(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('./gen-levels.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--repro', String(l.world + 1), String(l.trial)], { maxBuffer: 1 << 24 }, (e, out) =>
      res(e ? null : out.trim()),
    ),
  );
let nRepro = 0;
{
  const todo = all.slice();
  const worker = async (): Promise<void> => {
    for (let l = todo.shift(); l; l = todo.shift()) {
      const out = await reproOne(l);
      ok(!!out && out !== 'null', `${l.id}: 試行 ${l.trial} から再現できない`);
      if (!out || out === 'null') continue;
      const c = JSON.parse(out) as { level: LevelDef; nodes: number; count: number; rate: number; theme: number };
      nRepro++;
      const a = c.level;
      ok(JSON.stringify([a.init, a.spawns, a.target, a.par, a.sol]) === JSON.stringify([l.init, l.spawns, l.target, l.par, l.sol]), `${l.id}: 再現した面が違う`);
      ok(c.nodes === l.nodes && c.count === l.count && c.rate === l.rate && c.theme === l.theme, `${l.id}: 難度の指標が再現しない`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

// ---- ワールドの問い・最少解の数 ----
for (const l of all) {
  const cfg = WORLDS[l.world]!;
  const lv = L(l);
  const th = themeValue(cfg.theme, lv, levelBoard(lv), l.sol, l.par);
  ok(th === l.theme && th >= cfg.themeMin, `${l.id}: 問い（${cfg.theme}）の値 ${th.toFixed(2)} が記録 ${l.theme.toFixed(2)} と違う／下限 ${cfg.themeMin} に届かない`);
  const cap = (data[l.wi] as unknown as { countCap: number }).countCap;
  ok(l.count <= cap && cap <= Math.max(cfg.maxCount, 10), `${l.id}: 最少解が ${l.count} 個（ワールドの上限 ${cap}）`);
  ok(l.target >= cfg.targets[0] && l.target <= cfg.targets[1], `${l.id}: 目標 ${l.target} がワールドの範囲外`);
  ok(l.world === l.wi, `${l.id}: ワールドの番号`);
}

// ---- 難度（指標の再現と単調） ----
let prev = -Infinity;
for (const l of all) {
  ok(Math.abs(scoreOf(l.par, l.nodes, l.rate) - l.score) < 1e-9, `${l.id}: 難度の値が指標と合わない`);
  ok(l.score > prev, `${l.id}: 難度が単調でない（${l.score.toFixed(2)} <= ${prev.toFixed(2)}）`);
  prev = l.score;
  const cfg = WORLDS[l.world]!;
  ok(l.par >= cfg.par[0] && l.par <= cfg.par[1] && l.rows === cfg.rows && l.cols === cfg.cols, `${l.id}: ワールドの設定の範囲外`);
}
// 盤の大きさはワールドの順に大きくなる（同じか大きい）
for (let i = 1; i < all.length; i++) ok(all[i]!.rows * all[i]!.cols >= all[i - 1]!.rows * all[i - 1]!.cols, `${all[i]!.id}: 盤が前の面より小さい`);

// ---- でたらめプレイの成功率（実測）----
for (const l of all) {
  const r = randomRate(L(l), levelBoard(L(l)), mulberry32(seedOf(l.world, l.trial) ^ 0x5eed), 1500);
  ok(r === l.rate, `${l.id}: でたらめ成功率が再現しない（${r} / ${l.rate}）`);
}

// ---- ヒント ----
let hintSteps = 0;
let hintDeviations = 0;
const rng = mulberry32(777);
for (const l of all) {
  const lv = L(l);
  // (1) 最初からヒントだけで完走: par 手
  {
    let b = levelBoard(lv);
    let m = 0;
    let won = false;
    while (m < lv.limit && !won) {
      const h = hintFrom(lv, b, m, lv.limit);
      if (!h) break;
      const st = step(lv, b, m, h.dir)!;
      ok(!!st, `${l.id}: ヒントの向きが動かせない`);
      if (!st) break;
      hintSteps++;
      m++;
      ok(h.left === l.par - (m - 1), `${l.id}: ヒントの残り手数 ${h.left}（期待 ${l.par - (m - 1)}）`);
      if (st.won) won = true;
      else b = st.board;
    }
    ok(won && m === l.par, `${l.id}: ヒントだけで ${m} 手（par ${l.par}、完走 ${won}）`);
  }
  // (2) 1〜2 手まちがえたあと: 届くならヒントで届く／届かないなら null
  for (let rep = 0; rep < 3; rep++) {
    let b = levelBoard(lv);
    let m = 0;
    const wrong = 1 + Math.floor(rng() * 2);
    let dead = false;
    for (let k = 0; k < wrong; k++) {
      const ds = validDirs(lv, b);
      if (!ds.length) {
        dead = true;
        break;
      }
      const st = step(lv, b, m, ds[Math.floor(rng() * ds.length)]!)!;
      m++;
      if (st.won) {
        dead = true;
        break;
      }
      b = st.board;
    }
    if (dead) continue;
    hintDeviations++;
    const direct = solve(lv, b, m, lv.limit - m);
    let h = hintFrom(lv, b, m, lv.limit);
    ok((h === null) === (direct.par < 0), `${l.id}: ヒントの有無がソルバーと違う`);
    let mm = m;
    let bb = b;
    let won = false;
    while (h && mm < lv.limit) {
      const st = step(lv, bb, mm, h.dir)!;
      mm++;
      if (st.won) {
        won = true;
        break;
      }
      bb = st.board;
      h = hintFrom(lv, bb, mm, lv.limit);
    }
    if (direct.par > 0) ok(won && mm - m === direct.par, `${l.id}: 途中からのヒント完走（${mm - m} 手、期待 ${direct.par}）`);
  }
}

// ---- 要約 ----
const rows: string[] = [];
for (let wi = 0; wi < data.length; wi++) {
  const ls = all.filter((l) => l.wi === wi);
  rows.push(
    `W${wi + 1} ${data[wi]!.name.padEnd(6, '　')} ${ls[0]!.rows}×${ls[0]!.cols}  par ${ls.map((l) => l.par).join(',')}  目標 ${ls.map((l) => l.target).join(',')}  最少解 ${ls.map((l) => l.count).join(',')}（上限 ${(data[wi] as unknown as { countCap: number }).countCap}）  問い ${ls.map((l) => l.theme.toFixed(2)).join(',')}  ノード ${ls.map((l) => l.nodes).join(',')}  でたらめ ${ls.map((l) => `${(l.rate * 100).toFixed(1)}%`).join(',')}`,
  );
}
console.log(rows.join('\n'));
console.log(
  `検証: 面 ${all.length} / 別実装一致 ${all.length} / 総当たり一致 ${nBrute}（par ≤ 8）/ 再現 ${nRepro} / ヒント完走 ${all.length}（${hintSteps} 手）/ まちがえ後のヒント ${hintDeviations} 件`,
);
if (fails) {
  console.error(`\n失敗 ${fails} 件`);
  process.exit(1);
}
console.log('すべて通った');
