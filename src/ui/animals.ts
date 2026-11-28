// どうぶつの絵（コード製の SVG）。丸い顔・耳・目だけの簡潔な形で、段階ごとに色・大きさ・耳の形を変える。
// viewBox は 0 0 100 100。ひよこ（1）からぞう（8）まで。
import { NAMES } from '../logic.ts';

/** マスの地の色（段階ごとにやさしい色） */
export const TILE_BG = ['', '#fff3c4', '#e9e6f2', '#fde4ec', '#ffe2c4', '#f0dfcc', '#e8d3c4', '#ffe9a8', '#d9e6f4'] as const;

const EYE = (dx = 0, dy = 0): string =>
  `<ellipse cx="${37 + dx}" cy="${54 + dy}" rx="4.6" ry="5.4" fill="#4a3a3a"/><ellipse cx="${63 - dx}" cy="${54 + dy}" rx="4.6" ry="5.4" fill="#4a3a3a"/>` +
  `<circle cx="${38.6 + dx}" cy="${52 + dy}" r="1.6" fill="#fff"/><circle cx="${64.6 - dx}" cy="${52 + dy}" r="1.6" fill="#fff"/>`;
const CHEEK = (c = '#ff9fae'): string =>
  `<ellipse cx="27" cy="64" rx="6" ry="4" fill="${c}" opacity=".55"/><ellipse cx="73" cy="64" rx="6" ry="4" fill="${c}" opacity=".55"/>`;
const face = (fill: string, stroke: string, r = 37): string =>
  `<circle cx="50" cy="56" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;

const ART: Record<number, string> = {
  // ひよこ: 黄色い丸、頭の毛、くちばし
  1:
    face('#ffd84a', '#e8b21f', 34) +
    `<path d="M44 22 q-3 -9 -8 -10 M50 22 q0 -10 0 -13 M56 22 q3 -9 8 -10" fill="none" stroke="#e8b21f" stroke-width="3.2" stroke-linecap="round"/>` +
    EYE(0, 0) +
    `<path d="M44 62 L56 62 L50 70 Z" fill="#ff9a3c" stroke="#f07d1a" stroke-width="2" stroke-linejoin="round"/>` +
    CHEEK(),
  // ねずみ: 灰色、大きな丸い耳
  2:
    `<circle cx="24" cy="28" r="15" fill="#cfc8d8" stroke="#a79fb4" stroke-width="3"/><circle cx="24" cy="28" r="8" fill="#ffc2d0"/>` +
    `<circle cx="76" cy="28" r="15" fill="#cfc8d8" stroke="#a79fb4" stroke-width="3"/><circle cx="76" cy="28" r="8" fill="#ffc2d0"/>` +
    face('#e0dae8', '#a79fb4', 35) +
    EYE() +
    `<ellipse cx="50" cy="63" rx="3.6" ry="2.8" fill="#ff8ea6"/>` +
    `<path d="M36 68 L22 66 M36 72 L23 75 M64 68 L78 66 M64 72 L77 75" stroke="#a79fb4" stroke-width="2" stroke-linecap="round"/>` +
    CHEEK(),
  // うさぎ: 長い耳
  3:
    `<ellipse cx="36" cy="22" rx="10" ry="23" fill="#fff" stroke="#e6b8c6" stroke-width="3"/><ellipse cx="36" cy="24" rx="4.8" ry="15" fill="#ffc9d6"/>` +
    `<ellipse cx="64" cy="22" rx="10" ry="23" fill="#fff" stroke="#e6b8c6" stroke-width="3"/><ellipse cx="64" cy="24" rx="4.8" ry="15" fill="#ffc9d6"/>` +
    face('#fffafa', '#e6b8c6', 33) +
    EYE(0, 3) +
    `<ellipse cx="50" cy="64" rx="3" ry="2.4" fill="#ff8ea6"/><path d="M50 66 q-3 4 -6 1 M50 66 q3 4 6 1" fill="none" stroke="#4a3a3a" stroke-width="2.2" stroke-linecap="round"/>` +
    CHEEK('#ffb3c1'),
  // ねこ: 三角の耳、ひげ、ひたいの縞
  4:
    `<path d="M15 44 L18 12 L42 28 Z" fill="#f3a95b" stroke="#d98a34" stroke-width="3" stroke-linejoin="round"/><path d="M22 36 L23 20 L35 28 Z" fill="#ffc9d6"/>` +
    `<path d="M85 44 L82 12 L58 28 Z" fill="#f3a95b" stroke="#d98a34" stroke-width="3" stroke-linejoin="round"/><path d="M78 36 L77 20 L65 28 Z" fill="#ffc9d6"/>` +
    face('#f9bd78', '#d98a34', 36) +
    `<path d="M50 24 v9 M42 26 l2 7 M58 26 l-2 7" stroke="#d98a34" stroke-width="3" stroke-linecap="round"/>` +
    EYE() +
    `<path d="M47 62 L53 62 L50 66 Z" fill="#ff8ea6"/><path d="M50 66 q-4 5 -8 2 M50 66 q4 5 8 2" fill="none" stroke="#4a3a3a" stroke-width="2.2" stroke-linecap="round"/>` +
    `<path d="M30 62 L14 59 M30 67 L15 70 M70 62 L86 59 M70 67 L85 70" stroke="#d98a34" stroke-width="2" stroke-linecap="round"/>`,
  // いぬ: たれ耳、白い口もと、黒い鼻
  5:
    `<ellipse cx="19" cy="48" rx="12" ry="24" fill="#a8744a" stroke="#8a5a36" stroke-width="3" transform="rotate(10 19 48)"/>` +
    `<ellipse cx="81" cy="48" rx="12" ry="24" fill="#a8744a" stroke="#8a5a36" stroke-width="3" transform="rotate(-10 81 48)"/>` +
    face('#dcae82', '#8a5a36', 35) +
    `<ellipse cx="50" cy="66" rx="17" ry="13" fill="#fff6ea"/>` +
    EYE(0, -2) +
    `<ellipse cx="50" cy="60" rx="6.5" ry="4.8" fill="#3d2f2f"/><path d="M50 64 v4 M50 68 q-5 5 -9 1 M50 68 q5 5 9 1" fill="none" stroke="#3d2f2f" stroke-width="2.2" stroke-linecap="round"/>`,
  // くま: 丸い耳、大きめの口もと
  6:
    `<circle cx="24" cy="26" r="14" fill="#8c6246" stroke="#6e4a33" stroke-width="3"/><circle cx="24" cy="26" r="7" fill="#d9a98a"/>` +
    `<circle cx="76" cy="26" r="14" fill="#8c6246" stroke="#6e4a33" stroke-width="3"/><circle cx="76" cy="26" r="7" fill="#d9a98a"/>` +
    face('#a7765a', '#6e4a33', 38) +
    `<ellipse cx="50" cy="66" rx="15" ry="12" fill="#e8c9ae"/>` +
    EYE(-1, -2) +
    `<ellipse cx="50" cy="60" rx="5.6" ry="4.2" fill="#3d2f2f"/><path d="M50 64 v3 M50 67 q-4 4 -8 1 M50 67 q4 4 8 1" fill="none" stroke="#3d2f2f" stroke-width="2.2" stroke-linecap="round"/>`,
  // ライオン: たてがみ
  7:
    `<g fill="#e08a33" stroke="#b9661c" stroke-width="3">${Array.from({ length: 12 }, (_, i) => {
      const a = (i * 30 * Math.PI) / 180;
      return `<circle cx="${(50 + Math.cos(a) * 36).toFixed(1)}" cy="${(54 + Math.sin(a) * 36).toFixed(1)}" r="12"/>`;
    }).join('')}</g>` +
    `<circle cx="50" cy="54" r="40" fill="#e08a33"/>` +
    `<circle cx="27" cy="26" r="8" fill="#f6c46a" stroke="#b9661c" stroke-width="2.5"/><circle cx="73" cy="26" r="8" fill="#f6c46a" stroke="#b9661c" stroke-width="2.5"/>` +
    face('#f8cf7a', '#b9661c', 29) +
    `<ellipse cx="50" cy="66" rx="13" ry="10" fill="#fff0cf"/>` +
    EYE(-1, -3) +
    `<path d="M45 58 L55 58 L50 63 Z" fill="#7a4a2a" stroke="#7a4a2a" stroke-width="2" stroke-linejoin="round"/><path d="M50 63 v3 M50 66 q-4 4 -8 1 M50 66 q4 4 8 1" fill="none" stroke="#7a4a2a" stroke-width="2.2" stroke-linecap="round"/>`,
  // ぞう: 大きな耳、長い鼻、きば
  8:
    `<ellipse cx="14" cy="50" rx="17" ry="25" fill="#9fb4cd" stroke="#7a92b0" stroke-width="3"/><ellipse cx="16" cy="50" rx="9" ry="16" fill="#e9bccb"/>` +
    `<ellipse cx="86" cy="50" rx="17" ry="25" fill="#9fb4cd" stroke="#7a92b0" stroke-width="3"/><ellipse cx="84" cy="50" rx="9" ry="16" fill="#e9bccb"/>` +
    face('#b9cbe0', '#7a92b0', 34) +
    EYE(-1, -4) +
    `<path d="M40 64 q-2 22 10 24 q10 0 8 -10 M60 64 q2 22 -10 24" fill="#b9cbe0" stroke="#7a92b0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M33 70 q-6 8 -1 14 M67 70 q6 8 1 14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>` +
    CHEEK('#f2a3b8'),
};
// 1 つ上ほど少し大きい（段階が見て取れる）
const SCALE = (t: number): number => 0.74 + t * 0.02;

export function animalSvg(tier: number, cls = ''): string {
  const s = SCALE(tier);
  const art = ART[tier] ?? '';
  return `<svg class="animal ${cls}" viewBox="0 0 100 100" role="img" aria-label="${NAMES[tier] ?? ''}"><g transform="translate(50 52) scale(${s}) translate(-50 -52)">${art}</g></svg>`;
}
