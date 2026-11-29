// ワールドごとの「問い」を数にする物差し。生成（gen-levels.ts）と audit が同じ関数を使う。
//   corner : 最短手順が 2 つの隣り合う向きだけ（角に寄せる）          → 1（そうである）/ 0
//   spawn  : 出現マスを 1 つずらすと par 以内で作れなくなる割合        → 0〜1（出現マスを読む）
//   greedy : 目先の合体を優先する遊び方が失敗する                      → 1 / 0（先に作る順番）
//   trap   : 最短手順の途中で、別の向きに動かすと届かなくなる割合      → 0〜1（まちがえると詰む）
import { DIR_CHARS, step, type Dir, type LevelDef } from '../src/logic.ts';
import { solve } from '../src/solver.ts';

export type ThemeKind = 'none' | 'corner' | 'spawn' | 'greedy' | 'trap';
type Lv = Pick<LevelDef, 'rows' | 'cols' | 'spawns' | 'target' | 'limit'>;

export function cornerTheme(sol: string): number {
  const s = new Set(sol);
  if (s.size !== 2) return 0;
  return (s.has('U') && s.has('D')) || (s.has('L') && s.has('R')) ? 0 : 1;
}

/** 最少手数の手順を全部あげる（par が小さい面だけ）。 */
export function allMinimalSols(lv: Lv, init: Uint8Array, par: number): string[] {
  const out: string[] = [];
  const go = (b: Uint8Array, m: number, path: string): void => {
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const st = step(lv, b, m, d);
      if (!st) continue;
      if (st.won) {
        if (m + 1 === par) out.push(path + DIR_CHARS[d]);
        continue;
      }
      if (m + 1 < par) go(st.board, m + 1, path + DIR_CHARS[d]);
    }
  };
  go(init, 0, '');
  return out;
}

/** 出現マスを 1 つずらしたとき、最少手数の手順のうち使えなくなるものの割合（平均）。 */
export function spawnTheme(lv: Lv, init: Uint8Array, par: number): number {
  const n = init.length;
  const sols = allMinimalSols(lv, init, par);
  if (!sols.length) return 0;
  let bad = 0;
  let total = 0;
  for (let k = 0; k < par - 1; k++) {
    for (const off of [1, 5, 11]) {
      const c = (lv.spawns[k]![1] + off) % n;
      const sp = lv.spawns.map((x) => [x[0], x[1]] as [number, number]);
      sp[k] = [sp[k]![0], c];
      const lv2 = { ...lv, spawns: sp };
      for (const sol of sols) {
        total++;
        let b = init;
        let won = false;
        for (let m = 0; m < sol.length; m++) {
          const st = step(lv2, b, m, DIR_CHARS.indexOf(sol[m]!) as Dir);
          if (!st) break;
          if (st.won) {
            won = m + 1 === par;
            break;
          }
          b = st.board;
        }
        if (!won) bad++;
      }
    }
  }
  return total ? bad / total : 0;
}

/** 目先の合体の質量が最大の向きを選び続ける（同点は 動いたあとの数が少ない → U R D L の順）。届けば 0、届かなければ 1。 */
export function greedyTheme(lv: Lv, init: Uint8Array): number {
  let b = init;
  for (let m = 0; m < lv.limit; m++) {
    let best: ReturnType<typeof step> = null;
    let bestKey = -Infinity;
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const st = step(lv, b, m, d, true);
      if (!st) continue;
      if (st.won) return 0;
      let gain = 0;
      for (const mg of st.slide.merged) gain += 2 ** (mg.tier - 1);
      let cnt = 0;
      for (const v of st.merged) if (v) cnt++;
      const key = gain * 100 - cnt;
      if (key > bestKey) {
        bestKey = key;
        best = st;
      }
    }
    if (!best) return 1;
    b = best.board;
  }
  return 1;
}

export function trapTheme(lv: Lv, init: Uint8Array, sol: string): number {
  let b = init;
  let bad = 0;
  let alts = 0;
  for (let m = 0; m < sol.length; m++) {
    const want = DIR_CHARS.indexOf(sol[m]!) as Dir;
    for (const d of [0, 1, 2, 3] as Dir[]) {
      if (d === want) continue;
      const st = step(lv, b, m, d);
      if (!st) continue;
      alts++;
      if (st.won) continue;
      const r = solve(lv, st.board, m + 1, lv.limit - (m + 1), 400_000);
      if (r.par < 0) bad++;
    }
    b = step(lv, b, m, want)!.board;
  }
  return alts ? bad / alts : 0;
}

export function themeValue(kind: ThemeKind, lv: Lv, init: Uint8Array, sol: string, par: number): number {
  switch (kind) {
    case 'corner':
      return cornerTheme(sol);
    case 'spawn':
      return spawnTheme(lv, init, par);
    case 'greedy':
      return greedyTheme(lv, init);
    case 'trap':
      return trapTheme(lv, init, sol);
    default:
      return 0;
  }
}
