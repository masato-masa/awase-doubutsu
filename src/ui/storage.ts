import { ALL_LEVELS } from '../levels.ts';
import { starsFor } from '../logic.ts';

// v2: 40 面を作り直した（AD-3/4/6）ので、v1 の進捗（面番号ごとの★・あそびかけ）は引き継がない。
const KEY = 'awase-doubutsu:v2';
const KEY_PLAY = 'awase-doubutsu:play:v2';
const OLD_KEYS = ['awase-doubutsu:v1', 'awase-doubutsu:play:v1'];
type Rec = { stars: 1 | 2 | 3; best: number };

/** 保存できない環境（プライベートモードなど）でも落ちないように、メモリへ逃がす。 */
const mem = new Map<string, string>();
const kv = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set(k: string, v: string): void {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      mem.set(k, v);
    }
  },
  del(k: string): void {
    try {
      window.localStorage.removeItem(k);
    } catch {
      mem.delete(k);
    }
  },
};

const readObj = <T>(key: string): Record<string, T> => {
  try {
    const raw = kv.get(key);
    const p = raw ? (JSON.parse(raw) as Record<string, T>) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
};

for (const k of OLD_KEYS) kv.del(k);

export class Progress {
  private data: Record<string, Rec> = readObj<Rec>(KEY);
  /** あそびかけ: 面ごとの「これまでに押した向き」（出現が決まっているので、向きだけで盤を再現できる） */
  private plays: Record<string, string> = readObj<string>(KEY_PLAY);

  private save(): void {
    kv.set(KEY, JSON.stringify(this.data));
  }
  isCleared(id: string): boolean {
    return !!this.data[id];
  }
  stars(id: string): number {
    return this.data[id]?.stars ?? 0;
  }
  isUnlocked(id: string): boolean {
    const i = ALL_LEVELS.findIndex((l) => l.id === id);
    if (i < 0) return false;
    return i === 0 || this.isCleared(ALL_LEVELS[i - 1]!.id);
  }
  /** クリアを記録する。★ と手数は良いほうを残す。今回の ★ を返す。 */
  record(id: string, moves: number, par: number): number {
    const s = starsFor(moves, par);
    const old = this.data[id];
    this.data[id] = { stars: Math.max(s, old?.stars ?? 0) as 1 | 2 | 3, best: Math.min(moves, old?.best ?? 99) };
    this.save();
    this.dropPlay(id);
    return s;
  }
  total(): number {
    return ALL_LEVELS.reduce((n, l) => n + (this.isCleared(l.id) ? 1 : 0), 0);
  }
  starTotal(): number {
    return ALL_LEVELS.reduce((n, l) => n + this.stars(l.id), 0);
  }
  firstUncleared(): string {
    return (ALL_LEVELS.find((l) => !this.isCleared(l.id)) ?? ALL_LEVELS[ALL_LEVELS.length - 1]!).id;
  }
  unlockAll(): void {
    for (const l of ALL_LEVELS) if (!this.isCleared(l.id)) this.data[l.id] = { stars: 1, best: l.limit };
    this.save();
  }
  clear(): void {
    this.data = {};
    this.plays = {};
    kv.del(KEY);
    kv.del(KEY_PLAY);
  }

  play(id: string): string {
    const s = this.plays[id];
    return typeof s === 'string' && /^[URDL]*$/.test(s) ? s : '';
  }
  setPlay(id: string, dirs: string): void {
    if (!dirs) return this.dropPlay(id);
    this.plays[id] = dirs;
    kv.set(KEY_PLAY, JSON.stringify(this.plays));
  }
  dropPlay(id: string): void {
    if (!(id in this.plays)) return;
    delete this.plays[id];
    kv.set(KEY_PLAY, JSON.stringify(this.plays));
  }
}

export const settings = {
  sfx(): boolean {
    return kv.get('awase-doubutsu:sfx') !== '0';
  },
  setSfx(v: boolean): void {
    kv.set('awase-doubutsu:sfx', v ? '1' : '0');
  },
};
