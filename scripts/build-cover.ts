// all-game の棚に載せる表紙（200×200 の SVG を data URI にして標準出力へ）。  node --experimental-strip-types scripts/build-cover.ts
import { TILE_BG, animalSvg } from '../src/ui/animals.ts';

const tiers = [1, 4, 6, 8];
const tiles = tiers
  .map((t, i) => {
    const x = 28 + (i % 2) * 74;
    const y = 28 + Math.floor(i / 2) * 74;
    return `<g transform="translate(${x} ${y})"><rect width="68" height="68" rx="14" fill="${TILE_BG[t]}"/><svg x="3" y="3" width="62" height="62" viewBox="0 0 100 100">${animalSvg(t).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</svg></g>`;
  })
  .join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#f6f5ef"/><rect x="14" y="14" width="172" height="172" rx="26" fill="#e9dfd6"/>${tiles}</svg>`;
process.stdout.write('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
