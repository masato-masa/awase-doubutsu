import { iconGear } from '../icons.ts';
import { TILE_BG, animalSvg } from '../animals.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

/** ホームの絵: ひよこからぞうまで、しんかの順に並んでぽんぽんと出てくる。 */
const heroHtml = (): string =>
  Array.from({ length: 8 }, (_, i) => `<div class="hero-tile" style="animation-delay:${0.15 + i * 0.12}s;background:${TILE_BG[i + 1]}">${animalSvg(i + 1)}</div>`).join('');

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero" aria-hidden="true">${heroHtml()}</div>
          <h1 class="home-title">あわせどうぶつ</h1>
          <p class="home-sub">おなじ どうぶつを あわせて しんか</p>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
  };
  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
