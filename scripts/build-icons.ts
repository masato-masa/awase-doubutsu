// アプリアイコン: 地の上に 2×2 の盤、ひよこ・ねこ・くま・ぞう。  node --experimental-strip-types scripts/build-icons.ts
import { createRequire } from 'node:module';
import { TILE_BG, animalSvg } from '../src/ui/animals.ts';

const sharp = createRequire(import.meta.url)('sharp');
const svg = (size: number): string => {
  const o = 17;
  const u = 33;
  const tiers = [1, 4, 6, 8];
  const tiles = tiers
    .map((t, i) => {
      const x = o + (i % 2) * u + 1.5;
      const y = o + Math.floor(i / 2) * u + 1.5;
      return `<g transform="translate(${x} ${y})"><rect width="${u - 3}" height="${u - 3}" rx="7" fill="${TILE_BG[t]}"/><svg x="1" y="1" width="${u - 5}" height="${u - 5}" viewBox="0 0 100 100">${animalSvg(t).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</svg></g>`;
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
    `<rect width="100" height="100" fill="#f6f5ef"/><rect x="9" y="9" width="82" height="82" rx="18" fill="#e9dfd6"/>${tiles}</svg>`
  );
};
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']] as const) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
