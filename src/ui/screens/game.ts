import { getLevel, nextLevelId, ALL_LEVELS } from '../../levels.ts';
import { DIR_CHARS, DIR_NAMES, NAMES, levelBoard, step, validDirs, type Dir } from '../../logic.ts';
import { hintFrom } from '../../solver.ts';
import { animalSvg } from '../animals.ts';
import { BoardView } from '../boardview.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');
const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const lv = def;
  const next = nextLevelId(lv.id);
  const init = levelBoard(lv);
  let board = init;
  let dirs = '';
  /** 1 手ごとの「その前」の盤と向き（もどす用。無制限） */
  const history: { board: Uint8Array; dirs: string }[] = [];
  let over: null | 'clear' | 'fail' = null;
  let disposed = false;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  root.innerHTML = `
    <div class="app app-game game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(lv.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat stat-goal"><span class="stat-icon">${animalSvg(lv.target)}</span><span class="stat-label">${NAMES[lv.target]}まで</span><span class="stat-num left"></span></span>
          <span class="stat"><span class="stat-label">てかず</span><span class="stat-num stat-now moves">0</span><span class="stat-slash">/</span><span class="stat-num stat-total">${lv.par}</span></span>
        </div>
      </header>
      <div class="board-wrap">
        <div class="board-host"></div>
        <div class="toast" hidden></div>
      </div>
      <footer class="footer">
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <div class="message-animal"></div>
          <p class="message-title"></p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons"></div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const view = new BoardView(q('.board-host'), lv.rows, lv.cols);
  view.events.onMerge = (t) => sfx.merge(t);
  view.events.onSpawn = () => sfx.spawn();
  const toastEl = q('.toast');
  const msg = q('.game-message');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  let toastTimer = 0;
  const toast = (text: string, ms = 2400): void => {
    window.clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    if (ms > 0) toastTimer = window.setTimeout(() => (toastEl.hidden = true), ms);
  };
  const hideToast = (): void => {
    window.clearTimeout(toastTimer);
    toastEl.hidden = true;
  };

  const moves = (): number => dirs.length;
  const refresh = (): void => {
    const left = lv.limit - moves();
    q('.moves').textContent = String(moves());
    const l = q('.left');
    l.textContent = `あと ${left} 手`;
    l.hidden = moves() < lv.par; // ★3 の手数のうちは「てかず」だけ。そのあとから残りの手数を出す（二重に見せない）
    l.classList.toggle('low', left <= 2);
    undoBtn.disabled = history.length === 0;
  };
  const persist = (): void => {
    if (over !== 'clear') deps.store.setPlay(lv.id, dirs);
  };

  // 続きから: 押した向きを順にたどって、盤を再現する（出現が決まっているので、向きだけで足りる）
  const saved = deps.store.play(lv.id);
  if (saved) {
    let b = init;
    let d = '';
    let okay = true;
    for (const ch of saved) {
      const st = step(lv, b, d.length, DIR_CHARS.indexOf(ch) as Dir);
      if (!st || st.won || d.length >= lv.limit) {
        okay = false;
        break;
      }
      history.push({ board: b, dirs: d });
      b = st.board;
      d += ch;
    }
    if (okay) {
      board = b;
      dirs = d;
    } else {
      history.length = 0;
      deps.store.dropPlay(lv.id);
    }
  }
  view.setBoard(board);
  refresh();
  if (moves() >= lv.limit || validDirs(lv, board).length === 0) {
    // 手数ぎれ・動けない所で止まっていた: もどせるようにしておく
    later(() => showFail(), 200);
  }

  function showMessage(kind: 'clear' | 'fail', st = 0): void {
    q('.message-animal').innerHTML = kind === 'clear' ? animalSvg(lv.target) : '';
    q('.message-title').textContent = kind === 'clear' ? `${NAMES[lv.target]}ができた!` : moves() >= lv.limit ? 'てが足りなかった…' : '動けなくなった…';
    q('.message-stars').innerHTML = kind === 'clear' ? stars(st) : '';
    q('.message-sub').textContent =
      kind === 'clear'
        ? st === 3
          ? ''
          : `${moves()} 手（最短 ${lv.par} 手で ★3）`
        : '';
    q('.message-buttons').innerHTML =
      kind === 'clear'
        ? `${next ? '<button class="sheet-btn next-btn" type="button">次へ</button>' : ''}<button class="sheet-btn quiet again-btn" type="button">もう一度</button><button class="sheet-btn quiet select-btn" type="button">ステージへ</button>`
        : `<button class="sheet-btn undo-msg-btn" type="button">一つ戻す</button><button class="sheet-btn quiet retry-msg-btn" type="button">やり直し</button>`;
    msg.hidden = false;
  }
  function showFail(): void {
    if (over || (moves() < lv.limit && validDirs(lv, board).length > 0)) return;
    over = 'fail';
    sfx.fail();
    showMessage('fail');
  }

  const restore = (b: Uint8Array, d: string): void => {
    board = b;
    dirs = d;
    over = null;
    msg.hidden = true;
    view.setBoard(board);
    refresh();
    persist();
  };
  const doUndo = (): void => {
    if (over === 'clear' || !history.length) return;
    const h = history.pop()!;
    sfx.back();
    hideToast();
    restore(h.board, h.dirs);
  };
  const doReset = (): void => {
    if (over === 'clear' || (!dirs && !history.length)) return;
    sfx.back();
    hideToast();
    history.length = 0;
    restore(init, '');
  };

  const onSwipe = (d: Dir): void => {
    if (over || moves() >= lv.limit) return;
    view.settle();
    const st = step(lv, board, moves(), d, true);
    if (!st) {
      sfx.blocked();
      view.nudge(d);
      return;
    }
    hideToast();
    history.push({ board, dirs });
    board = st.board;
    dirs += DIR_CHARS[d];
    view.apply(st);
    sfx.slide();
    refresh();
    if (st.won) {
      over = 'clear';
      const s = deps.store.record(lv.id, moves(), lv.par);
      later(() => {
        const wait = view.celebrate(lv.target);
        sfx.clear();
        later(() => showMessage('clear', s), wait);
      }, SLIDE_AFTER);
      return;
    }
    persist();
    if (moves() >= lv.limit || validDirs(lv, board).length === 0) later(() => showFail(), 700);
  };
  view.events.onSwipe = onSwipe;
  const SLIDE_AFTER = 160;

  let hinting = false;
  const doHint = (): void => {
    if (over || hinting) return;
    hinting = true;
    toast('考え中…', 0);
    later(() => {
      hinting = false;
      let dir: Dir | null = null;
      let left = 0;
      if (dirs === lv.sol.slice(0, dirs.length) && dirs.length < lv.par) {
        dir = DIR_CHARS.indexOf(lv.sol[dirs.length]!) as Dir;
        left = lv.par - dirs.length;
      } else {
        const h = hintFrom(lv, board, moves(), lv.limit);
        if (h) {
          dir = h.dir;
          left = h.left;
        }
      }
      sfx.hint();
      if (dir === null) {
        toast('ここからは届かないよ。一つもどそう', 2800);
        undoBtn.classList.remove('pulse');
        void undoBtn.offsetWidth;
        undoBtn.classList.add('pulse');
        return;
      }
      view.showHint(dir);
      toast(`${DIR_NAMES[dir]}へ。あと ${left} 手でできるよ`, 2600);
    }, 30);
  };

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn') || t.closest('.undo-msg-btn')) doUndo();
    else if (t.closest('.retry-btn') || t.closest('.retry-msg-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropPlay(lv.id);
      deps.go({ screen: 'play', levelId: lv.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || document.querySelector('.overlay:not([hidden]):not(.game-message)')) return;
    if (ev.key === 'z') return doUndo();
    const d = KEYS[ev.key];
    if (d === undefined) return;
    ev.preventDefault();
    onSwipe(d);
  };
  document.addEventListener('keydown', onKey);

  return () => {
    disposed = true;
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(toastTimer);
    root.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
    view.destroy();
  };
}
