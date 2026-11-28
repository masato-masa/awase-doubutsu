import data from './levels.json';
import type { LevelDef, Spawn } from './logic.ts';

export interface WorldDef {
  id: string;
  name: string;
  levels: LevelDef[];
}

export const WORLDS: WorldDef[] = data.map((w, i) => ({
  id: `W${i + 1}`,
  name: w.name,
  levels: w.levels.map((l) => ({
    id: l.id,
    rows: l.rows,
    cols: l.cols,
    init: l.init,
    spawns: l.spawns as unknown as Spawn[],
    target: l.target,
    par: l.par,
    limit: l.limit,
    sol: l.sol,
  })),
}));
export const ALL_LEVELS: LevelDef[] = WORLDS.flatMap((w) => w.levels);
export const getLevel = (id: string): LevelDef | undefined => ALL_LEVELS.find((l) => l.id === id);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
