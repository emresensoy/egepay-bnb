// Renders the submission images: a square logo and a 16:9 cover with an app screenshot.
//
//   node web/scripts/make-images.mjs
//
// Needs media/recordings/driver.mp4 and cues.md from record-pitch.mjs.
// Output (git-ignored): media/egepay-logo.png (512×512), media/egepay-cover.png (1920×1080) and, for the
// submission's image gallery, media/gallery/1-4*.png (1280×720). Gallery 4 is taken from media/egepay-pitch.mp4.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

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

// Gallery 3: the same session as the driver and the auditor see it, beside the access table.
const frame = (file, at, crop) => {
  const out = `${MEDIA}build/${crop.replace(/:/g, '-')}.png`;
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-ss',
    String(at),
    '-i',
    `${MEDIA}recordings/${file}`,
    '-frames:v',
    '1',
    '-vf',
    `crop=${crop}`,
    out,
  ]);
  return `data:image/png;base64,${readFileSync(out).toString('base64')}`;
};
const auditorDone = Number(
  readFileSync(`${MEDIA}recordings/cues.md`, 'utf8').match(/^\| auditor \| view:done \| ([\d.]+) \|$/m)[1],
);
const driverRow = frame('driver.mp4', stopDone + 1, '816:151:345:832');
const auditorRow = frame('auditor.mp4', auditorDone, '816:198:345:492');
const panel = frame('driver.mp4', stopDone + 1, '400:730:1178:190');
const views = `<!doctype html><html><head><style>${BASE}
  body{width:1280px;height:720px;padding:34px 44px}
  h1{font-size:36px;margin-bottom:6px} .sub{color:#c9d1dc;font-size:20px;margin-bottom:22px}
  .row{display:flex;gap:28px} .col{width:760px} .label{color:#f0b90b;font-size:20px;font-weight:bold;margin:0 0 8px}
  .col img{width:760px;border-radius:10px;display:block;margin-bottom:20px} .panel img{height:540px;border-radius:10px}
  </style></head><body>
  <h1>One session, two views</h1><div class="sub">Each party decrypts only the values it was granted</div>
  <div class="row"><div class="col">
    <div class="label">Driver: own energy, cost and debt</div><img src="${driverRow}">
    <div class="label">Auditor appointed later: earlier sessions stay hidden</div><img src="${auditorRow}">
  </div><div class="panel"><img src="${panel}"></div></div>
  </body></html>`;

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
mkdirSync(`${MEDIA}gallery`, { recursive: true });
for (const [name, html, width, height] of [
  ['egepay-logo.png', logo, 512, 512],
  ['egepay-cover.png', cover, 1920, 1080],
  ['gallery/3-who-sees-what.png', views, 1280, 720],
]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${MEDIA}${name}` });
  await page.close();
  console.log(`wrote media/${name}`);
}
await browser.close();

// Gallery 1, 2 and 4: the cover, the architecture diagram and the video's "What the chain sees" scene.
const scale = (input, output, seek = []) =>
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    ...seek,
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    'scale=1280:720:flags=lanczos',
    output,
  ]);
scale(`${MEDIA}egepay-cover.png`, `${MEDIA}gallery/1-cover.png`);
scale(`${MEDIA}recordings/architecture.png`, `${MEDIA}gallery/2-architecture.png`);
scale(`${MEDIA}egepay-pitch.mp4`, `${MEDIA}gallery/4-what-the-chain-sees.png`, ['-ss', '113']);
console.log('wrote media/gallery/');
