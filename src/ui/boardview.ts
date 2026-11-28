// 盤の表示と、スワイプ・矢印キーの入力。
// レイアウトは「盤の大きさを 1 度決めたら、どうぶつは position: absolute + transform だけで動かす」ので、
// 操作で 1px もずれない。動きは WAAPI のバネ（overshoot するイージング）。
import { animalSvg, TILE_BG } from './animals.ts';
import type { Dir, Step } from '../logic.ts';

export const SLIDE_MS = 120;
const SWIPE_PX = 7;
const SPRING = 'cubic-bezier(0.34, 1.7, 0.5, 1)';
const DIR_VEC: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export interface BoardEvents {
  onSwipe: (d: Dir) => void;
  onMerge: (tier: number) => void;
  onSpawn: () => void;
}

export class BoardView {
  events: BoardEvents = { onSwipe: () => {}, onMerge: () => {}, onSpawn: () => {} };
  private board: HTMLElement;
  private cellsEl: HTMLElement;
  private layer: HTMLElement;
  private tiles: (HTMLElement | null)[];
  private cell = 0;
  private pad = 8;
  private gap = 3;
  private timer = 0;
  private pending: (() => void) | null = null;
  private ro: ResizeObserver;
  private downAt: { x: number; y: number; id: number } | null = null;
  private hintEl: HTMLElement | null = null;
  private hintTimer = 0;
  private extra = new Set<number>();

  constructor(
    private host: HTMLElement,
    readonly rows: number,
    readonly cols: number,
  ) {
    host.innerHTML = `<div class="board"><div class="cells"></div><div class="tiles"></div></div>`;
    this.board = host.querySelector<HTMLElement>('.board')!;
    this.cellsEl = host.querySelector<HTMLElement>('.cells')!;
    this.layer = host.querySelector<HTMLElement>('.tiles')!;
    this.tiles = new Array(rows * cols).fill(null);
    // 行・列を明示した grid で、空きマスの地を並べる
    this.cellsEl.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    this.cellsEl.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    this.cellsEl.innerHTML = Array.from({ length: rows * cols }, () => '<div class="slot"></div>').join('');
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(host);
    this.layout();
    host.addEventListener('pointerdown', this.onDown);
    host.addEventListener('pointermove', this.onMove);
    host.addEventListener('pointerup', this.onUp);
    host.addEventListener('pointercancel', this.onUp);
  }

  /** 盤の大きさを決める。大きさはここでしか変えない。 */
  private layout(): void {
    const W = this.host.clientWidth;
    const H = this.host.clientHeight;
    if (!W || !H) return;
    const pad = this.pad;
    const cell = Math.max(24, Math.floor(Math.min((W - 2 * pad) / this.cols, (H - 2 * pad) / this.rows, 104)));
    this.cell = cell;
    const bw = cell * this.cols + 2 * pad;
    const bh = cell * this.rows + 2 * pad;
    Object.assign(this.board.style, {
      width: `${bw}px`,
      height: `${bh}px`,
      left: `${Math.floor((W - bw) / 2)}px`,
      top: `${Math.floor((H - bh) / 2)}px`,
    });
    Object.assign(this.cellsEl.style, { left: `${pad}px`, top: `${pad}px`, width: `${cell * this.cols}px`, height: `${cell * this.rows}px` });
    this.tiles.forEach((el, i) => el && this.place(el, i, false));
  }

  private xy(i: number): [number, number] {
    const r = Math.floor(i / this.cols);
    const c = i % this.cols;
    return [this.pad + c * this.cell + this.gap, this.pad + r * this.cell + this.gap];
  }
  private place(el: HTMLElement, i: number, animate: boolean): void {
    const [x, y] = this.xy(i);
    const s = this.cell - this.gap * 2;
    el.style.width = `${s}px`;
    el.style.height = `${s}px`;
    el.style.transition = animate ? `transform ${SLIDE_MS}ms cubic-bezier(0.25, 0.8, 0.3, 1)` : 'none';
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
  private make(tier: number, i: number): HTMLElement {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.tier = String(tier);
    el.innerHTML = `<div class="tile-in" style="background:${TILE_BG[tier]}">${animalSvg(tier)}</div>`;
    this.place(el, i, false);
    this.layer.appendChild(el);
    return el;
  }
  private setTier(el: HTMLElement, tier: number): void {
    el.dataset.tier = String(tier);
    const inn = el.firstElementChild as HTMLElement;
    inn.style.background = TILE_BG[tier]!;
    inn.innerHTML = animalSvg(tier);
  }
  private inner(el: HTMLElement): HTMLElement {
    return el.firstElementChild as HTMLElement;
  }

  /** 途中の動きを今すぐ終わらせる（次の操作・もどすの前に呼ぶ） */
  settle(): void {
    window.clearTimeout(this.timer);
    const p = this.pending;
    this.pending = null;
    p?.();
  }

  /** 盤を丸ごと置き直す（はじめ・もどす・やりなおし）。動きはつけない。 */
  setBoard(b: Uint8Array): void {
    this.settle();
    this.hideHint();
    for (const el of this.tiles) el?.remove();
    this.layer.innerHTML = '';
    this.tiles = new Array(this.rows * this.cols).fill(null);
    b.forEach((t, i) => {
      if (t) this.tiles[i] = this.make(t, i);
    });
  }

  /** 1 手ぶんの動き: 滑る → 合体でふくらむ → 新しいどうぶつがぽんと出る */
  apply(st: Step): void {
    this.settle();
    this.hideHint();
    const next: (HTMLElement | null)[] = new Array(this.tiles.length).fill(null);
    const removals: HTMLElement[] = [];
    const upgrades: { el: HTMLElement; tier: number }[] = [];
    for (const m of st.slide.moves) {
      if (m.merge) continue;
      const el = this.tiles[m.from]!;
      next[m.to] = el;
      this.place(el, m.to, true);
    }
    for (const m of st.slide.moves) {
      if (!m.merge) continue;
      const el = this.tiles[m.from]!;
      this.place(el, m.to, true);
      removals.push(el);
      upgrades.push({ el: next[m.to]!, tier: m.tier });
    }
    this.tiles = next;
    this.pending = () => {
      for (const e of removals) e.remove();
      for (const u of upgrades) {
        this.setTier(u.el, u.tier);
        this.pop(u.el, 1.3, 300);
        this.sparkle(u.el);
        this.events.onMerge(u.tier);
      }
      if (st.spawnCell >= 0) {
        const el = this.make(st.spawnTier, st.spawnCell);
        this.tiles[st.spawnCell] = el;
        this.inner(el).animate(
          [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 260, easing: SPRING },
        );
        this.events.onSpawn();
      }
    };
    this.timer = window.setTimeout(() => this.settle(), SLIDE_MS + 4);
  }

  private pop(el: HTMLElement, k: number, ms: number): void {
    this.inner(el).animate([{ transform: 'scale(1)' }, { transform: `scale(${k})`, offset: 0.4 }, { transform: 'scale(1)' }], {
      duration: ms,
      easing: SPRING,
    });
  }
  private center(el: HTMLElement): [number, number] {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform);
    const s = this.cell - this.gap * 2;
    return [Number(m?.[1] ?? 0) + s / 2, Number(m?.[2] ?? 0) + s / 2];
  }
  private sparkle(el: HTMLElement): void {
    const [cx, cy] = this.center(el);
    const d = document.createElement('div');
    d.className = 'spark';
    d.style.left = `${cx}px`;
    d.style.top = `${cy}px`;
    this.layer.appendChild(d);
    d.animate([{ transform: 'translate(-50%,-50%) scale(0.5)', opacity: 0.9 }, { transform: 'translate(-50%,-50%) scale(2)', opacity: 0 }], {
      duration: 420,
      easing: 'ease-out',
    }).onfinish = () => d.remove();
  }

  /** 動かせない向きを押した: 盤全体が少しだけ押されて戻る */
  nudge(d: Dir): void {
    const [vx, vy] = DIR_VEC[d]!;
    this.layer.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${vx * 6}px, ${vy * 6}px)`, offset: 0.35 }, { transform: 'translate(0,0)' }], {
      duration: 240,
      easing: 'ease-out',
    });
  }

  /** ヒント: 押す向きを大きな矢印で */
  showHint(d: Dir): void {
    this.hideHint();
    const el = document.createElement('div');
    el.className = 'hint-arrow';
    el.style.transform = `translate(-50%, -50%) rotate(${d * 90}deg)`;
    el.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 40 V10 M10 22 L24 8 L38 22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 40 V10 M10 22 L24 8 L38 22" fill="none" stroke="var(--hint)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    this.board.appendChild(el);
    this.hintEl = el;
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'forwards' });
    this.hintTimer = window.setTimeout(() => this.hideHint(), 2600);
  }
  hideHint(): void {
    window.clearTimeout(this.hintTimer);
    this.hintEl?.remove();
    this.hintEl = null;
  }

  /** 目標達成: 目標のどうぶつがはずみ、まわりに紙ふぶき。待つ時間(ms)を返す。 */
  celebrate(target: number): number {
    const colors = ['#ee6f95', '#ffcf3f', '#5fb48c', '#9179d1', '#ff9d2e'];
    for (const el of this.tiles) {
      if (!el || el.dataset.tier !== String(target)) continue;
      this.pop(el, 1.45, 700);
      const [cx, cy] = this.center(el);
      for (let k = 0; k < 22; k++) {
        const c = document.createElement('div');
        c.className = 'confetti';
        c.style.left = `${cx}px`;
        c.style.top = `${cy}px`;
        c.style.background = colors[k % colors.length]!;
        this.layer.appendChild(c);
        const a = (k / 22) * Math.PI * 2 + Math.random() * 0.3;
        const r = this.cell * (0.9 + Math.random() * 0.9);
        c.animate(
          [
            { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
            { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r}px)) scale(0.6) rotate(${Math.random() * 360}deg)`, opacity: 0 },
          ],
          { duration: 800 + Math.random() * 300, easing: 'cubic-bezier(0.2,0.8,0.3,1)' },
        ).onfinish = () => c.remove();
      }
    }
    return 850;
  }

  // ---- 入力 ----
  private onDown = (ev: PointerEvent): void => {
    if (this.downAt) return;
    this.downAt = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    try {
      this.host.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
  };
  private onMove = (ev: PointerEvent): void => {
    const s = this.downAt;
    if (!s || ev.pointerId !== s.id) return;
    const dx = ev.clientX - s.x;
    const dy = ev.clientY - s.y;
    if (Math.hypot(dx, dy) < SWIPE_PX) return;
    // 1 回のなぞりで 1 手。離すまで次は出さない
    this.downAt = { ...s, id: -1 };
    const d: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    this.events.onSwipe(d);
  };
  private onUp = (ev: PointerEvent): void => {
    if (this.downAt && (this.downAt.id === ev.pointerId || this.downAt.id === -1)) this.downAt = null;
  };

  destroy(): void {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.hintTimer);
    this.pending = null;
    this.ro.disconnect();
    this.host.removeEventListener('pointerdown', this.onDown);
    this.host.removeEventListener('pointermove', this.onMove);
    this.host.removeEventListener('pointerup', this.onUp);
    this.host.removeEventListener('pointercancel', this.onUp);
  }
}
