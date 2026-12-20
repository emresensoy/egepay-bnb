// Renders the submission images: a square logo and a 16:9 cover with an app screenshot.
//
//   node web/scripts/make-images.mjs
//
// Needs media/recordings/driver.mp4 and cues.md from record-pitch.mjs.
// Output (git-ignored): media/egepay-logo.png (512×512) and media/egepay-cover.png (1920×1080).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { chromium } from '@playwright/test';

const MEDIA = new URL('../../media/', import.meta.url).pathname;
const SHOT = `${MEDIA}build/cover-app.png`;

// The driver's view right after "Stop and pay", cropped to the app.
const stopDone = Number(
  readFileSync(`${MEDIA}recordings/cues.md`, 'utf8').match(/^\| driver \| stop:done \| ([\d.]+) \|$/m)[1],
);
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-ss',
  String(stopDone + 1),
  '-i',
  `${MEDIA}recordings/driver.mp4`,
  '-frames:v',
  '1',
  '-vf',
  'crop=1250:1010:335:0',
  SHOT,
]);
const screenshot = `data:image/png;base64,${readFileSync(SHOT).toString('base64')}`;

// A padlock with a charging bolt: the mark of the logo and the cover.
const MARK = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <path d="M30 44 V32 a20 20 0 0 1 40 0 V44" fill="none" stroke="#f0b90b" stroke-width="9" stroke-linecap="round"/>
  <rect x="16" y="42" width="68" height="52" rx="12" fill="#f0b90b"/>
  <path d="M54 50 L38 71 H49 L45 87 L62 64 H51 Z" fill="#101418"/>
</svg>`;

const BASE = `*{box-sizing:border-box;margin:0} body{background:#101418;color:#fff;font-family:'DejaVu Sans',sans-serif;overflow:hidden}
  .word{font-weight:bold;letter-spacing:-1px} .word span{color:#f0b90b}`;

const logo = `<!doctype html><html><head><style>${BASE}
  body{width:512px;height:512px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
  .mark{width:250px;height:250px} .word{font-size:84px}
  </style></head><body><div class="mark">${MARK}</div><div class="word">Ege<span>Pay</span></div></body></html>`;

const cover = `<!doctype html><html><head><style>${BASE}
  body{width:1920px;height:1080px;background:radial-gradient(circle at 78% 40%,#24303c 0,#101418 62%)}
  .left{position:absolute;left:100px;top:0;bottom:0;width:640px;display:flex;flex-direction:column;justify-content:center}
  .brand{display:flex;align-items:center;gap:26px} .mark{width:130px;height:130px} .word{font-size:120px}
  h1{font-size:46px;line-height:1.2;margin:46px 0 28px;font-weight:bold}
  p{font-size:30px;line-height:1.5;color:#c9d1dc}
  .tags{margin-top:46px;display:flex;gap:14px;flex-wrap:wrap}
  .tags span{border:2px solid #f0b90b;color:#f0b90b;border-radius:40px;padding:10px 22px;font-size:24px}
  img{position:absolute;right:80px;top:140px;width:1020px;border-radius:16px;box-shadow:0 30px 80px #000a;border:1px solid #2c3440}
  </style></head><body>
  <div class="left">
    <div class="brand"><div class="mark">${MARK}</div><div class="word">Ege<span>Pay</span></div></div>
    <h1>Confidential EV charging payments on BNB Chain</h1>
    <p>Tariffs, meter readings and payments stay encrypted with Zama FHE. Each party decrypts only its own numbers.</p>
    <div class="tags"><span>BNB Smart Chain</span><span>Zama FHEVM</span><span>ERC-7984</span></div>
  </div>
  <img src="${screenshot}">
  </body></html>`;

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
for (const [name, html, width, height] of [
  ['egepay-logo.png', logo, 512, 512],
  ['egepay-cover.png', cover, 1920, 1080],
]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${MEDIA}${name}` });
  await page.close();
  console.log(`wrote media/${name}`);
}
await browser.close();
