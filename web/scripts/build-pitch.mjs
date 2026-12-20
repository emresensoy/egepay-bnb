// Assembles the 3-minute pitch video from the recordings (record-pitch.mjs), the opening shot and music
// (docs/video/make-opening.sh) and the synthetic narration (docs/video/narration.txt, rendered with Piper).
//
//   node web/scripts/build-pitch.mjs
//
// Output (git-ignored): media/egepay-pitch.mp4 and media/egepay-pitch.srt.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { chromium } from '@playwright/test';

const ROOT = new URL('../../', import.meta.url).pathname;
const MEDIA = `${ROOT}media`;
const REC = `${MEDIA}/recordings`;
const TTS = `${MEDIA}/tts`;
const WORK = `${MEDIA}/build`;
const FPS = 30;
const W = 1920;
const H = 1080;
const BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high'];
mkdirSync(WORK, { recursive: true });

const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const duration = (file) =>
  Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
      encoding: 'utf8',
    }),
  );

// ---------------------------------------------------------------- narration
const narration = Object.fromEntries(
  readFileSync(`${ROOT}docs/video/narration.txt`, 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('|')),
);
const piper = `${ROOT}.venv/bin/piper`;
for (const [id, text] of Object.entries(narration)) {
  const wav = `${TTS}/${id}.wav`;
  if (existsSync(wav)) continue;
  execFileSync(
    piper,
    ['-m', `${TTS}/en_US-ljspeech-high.onnx`, '--length-scale', '1.05', '--sentence-silence', '0.25', '-f', wav],
    {
      input: text,
      stdio: ['pipe', 'ignore', 'ignore'],
    },
  );
}

// ---------------------------------------------------------------- timeline
// Each segment: length in seconds, its narration, and where the voice starts within it.
const SEGMENTS = [
  { id: 's01', length: 15, voiceAt: 1.0 },
  { id: 's02', length: 19, voiceAt: 0.6 },
  { id: 's03', length: 24, voiceAt: 0.6 },
  { id: 's04', length: 17, voiceAt: 0.5 },
  { id: 's05', length: 12, voiceAt: 0.5 },
  { id: 's06', length: 16, voiceAt: 0.5 },
  { id: 's07', length: 11, voiceAt: 0.6 },
  { id: 's08', length: 19, voiceAt: 0.4 },
  { id: 's09', length: 15, voiceAt: 0.5 },
  { id: 's10', length: 19, voiceAt: 0.6 },
];
let clock = 0;
for (const segment of SEGMENTS) {
  segment.start = clock;
  segment.voice = duration(`${TTS}/${segment.id}.wav`);
  if (segment.voiceAt + segment.voice > segment.length - 0.2)
    throw new Error(`${segment.id}: narration (${segment.voice.toFixed(1)} s) does not fit in ${segment.length} s`);
  clock += segment.length;
}
const TOTAL = clock;
console.log(`timeline ${TOTAL} s`);

// ---------------------------------------------------------------- HTML scenes, rendered frame by frame
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });

async function renderScene(name, html, seconds) {
  const out = `${WORK}/${name}.mp4`;
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60_000 });
  await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
  const encoder = spawn(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', ...ENC, out],
    {
      stdio: ['pipe', 'inherit', 'inherit'],
    },
  );
  const frames = Math.round(seconds * FPS);
  for (let i = 0; i < frames; i++) {
    await page.evaluate((ms) => document.getAnimations().forEach((a) => (a.currentTime = ms)), (i * 1000) / FPS);
    encoder.stdin.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  encoder.stdin.end();
  await new Promise((resolve, reject) =>
    encoder.on('close', (code) => (code === 0 ? resolve() : reject(new Error(name)))),
  );
  await page.close();
  console.log(`scene ${name}: ${frames} frames`);
  return out;
}

const BASE_CSS = `
  *{box-sizing:border-box} body{margin:0;width:${W}px;height:${H}px;background:#f5f6f8;color:#14171c;
  font-family:'DejaVu Sans',sans-serif;overflow:hidden}
  .in{opacity:0;animation:in .6s ease-out forwards} @keyframes in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
  .mono{font-family:'DejaVu Sans Mono',monospace}`;
const ready = `<script>document.fonts.ready.then(()=>document.body.dataset.ready='1')</script>`;

// 0:15 Illustration: what a transparent ledger would reveal (made-up data, labelled as such).
const ROWS = [
  ['08:12', 'Fleet A · 0x3c4…91be', 'Depot 3 · Bornova', '42.7 kWh', '0.30 USDC/kWh', '12.81 USDC'],
  ['08:31', 'Fleet B · 0x7d1…0a44', 'Depot 3 · Bornova', '18.2 kWh', '0.25 USDC/kWh', '4.55 USDC'],
  ['09:05', 'Fleet A · 0x3c4…91be', 'Depot 7 · Karşıyaka', '51.0 kWh', '0.30 USDC/kWh', '15.30 USDC'],
  ['09:40', 'Fleet C · 0x52e…7f03', 'Depot 3 · Bornova', '27.4 kWh', '0.32 USDC/kWh', '8.77 USDC'],
  ['10:02', 'Fleet A · 0x3c4…91be', 'Depot 9 · Torbalı', '38.9 kWh', '0.30 USDC/kWh', '11.67 USDC'],
];
const illustration = `<!doctype html><html><head><style>${BASE_CSS}
  h1{font-size:44px;margin:90px 140px 8px} .sub{margin:0 140px 40px;color:#666;font-size:26px}
  table{margin:0 140px;width:1640px;border-collapse:collapse;font-size:27px;background:#fff;box-shadow:0 2px 10px #0001}
  th{text-align:left;padding:18px 20px;background:#e9ebef;font-size:24px;color:#444} td{padding:18px 20px;border-top:1px solid #e3e5e9}
  .col{animation:col 1s ease-out forwards;opacity:1} td.c4,td.c5,td.c6{position:relative}
  .hl{position:absolute;border:5px solid #d93025;border-radius:10px;background:#d930250f;opacity:0;animation:in .5s ease-out forwards}
  .tag{position:absolute;text-align:center;color:#d93025;font-weight:bold;font-size:28px;opacity:0;animation:in .5s ease-out forwards}
  .banner{position:absolute;left:0;right:0;bottom:70px;text-align:center;font-size:46px;font-weight:bold;color:#d93025;opacity:0;animation:in .6s ease-out forwards}
  .note{position:absolute;right:140px;top:100px;font-size:22px;color:#888;border:2px solid #bbb;border-radius:8px;padding:6px 14px}
  </style></head><body>
  <h1>A public payment ledger for EV charging</h1><div class="sub">Every field is readable by anyone, competitors included</div>
  <div class="note">Illustration · made-up data</div>
  <table><tr><th>Time</th><th>Payer</th><th>Charge point</th><th>Energy</th><th>Tariff</th><th>Amount</th></tr>
  ${ROWS.map((r, i) => `<tr class="in" style="animation-delay:${0.8 + i * 0.6}s">${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}
  </table>
  <div class="banner" style="animation-delay:12.5s">Your routes and your prices, published</div>
  <script>
  // Boxes follow the real column positions: Energy, Tariff, Amount.
  document.fonts.ready.then(() => {
    const marks = [[4, 'routes', 5.5], [5, 'prices', 8.2], [6, 'revenue', 10.2]];
    for (const [col, label, delay] of marks) {
      const head = document.querySelector('tr th:nth-child(' + col + ')').getBoundingClientRect();
      const last = document.querySelector('tr:last-child td:nth-child(' + col + ')').getBoundingClientRect();
      const box = document.createElement('div');
      box.className = 'hl';
      Object.assign(box.style, { left: head.left + 4 + 'px', top: head.top + 'px', width: head.width - 8 + 'px',
        height: last.bottom - head.top + 'px', animationDelay: delay + 's' });
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.textContent = label;
      Object.assign(tag.style, { left: head.left + 'px', width: head.width + 'px', top: last.bottom + 16 + 'px',
        animationDelay: delay + 's' });
      document.body.append(box, tag);
    }
    document.body.dataset.ready = '1';
  });
  </script></body></html>`;

// 0:35 Architecture, highlighted in step with the narration.
const MERMAID = `flowchart LR
    subgraph People["In the browser"]
        O["Charge-point owner"]
        D["Driver / fleet"]
        A["Auditor"]
    end
    G["Charger gateway"]
    subgraph Chain["BNB Smart Chain"]
        R["MachineRegistry<br/>encrypted tariff"]
        U["UsageMeter<br/>encrypted energy"]
        B["EgePayBilling<br/>cost = tariff × energy"]
        T["cUSDCMock<br/>ERC-7984"]
    end
    Z["Zama FHE<br/>coprocessors + KMS"]
    O -->|"encrypted tariff"| R
    G -->|"encrypted Wh"| U
    D -->|"encrypted deposit"| B
    R --> B
    U --> B
    B -->|"confidential payment"| T
    B -.->|"FHE on ciphertexts"| Z
    Z -.->|"each party decrypts its own values"| People`;
const HIGHLIGHTS = [
  { nodes: ['Z'], from: 3.5, to: 7.2 },
  { nodes: ['O', 'R'], from: 7.4, to: 9.6 },
  { nodes: ['G', 'U'], from: 9.7, to: 12.2 },
  { nodes: ['B'], from: 12.3, to: 17.6 },
  { nodes: ['T'], from: 17.8, to: 23.5 },
];
const diagram = `<!doctype html><html><head><style>${BASE_CSS}
  body{background:#fff;display:flex;align-items:center;justify-content:center}
  @keyframes hl{0%{opacity:0}8%{opacity:1}92%{opacity:1}100%{opacity:0}}
  .ring{position:absolute;border:7px solid #f0b90b;border-radius:14px;box-shadow:0 0 0 6px #f0b90b44;opacity:0;pointer-events:none}
  </style></head><body><pre class="mermaid">${MERMAID.replace(/</g, '&lt;')}</pre>
  <script type="module">
  import m from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  m.initialize({startOnLoad:false,theme:'base',themeVariables:{primaryColor:'#fff8e1',primaryBorderColor:'#f0b90b',lineColor:'#555',fontSize:'26px'}});
  await m.run();
  const svg=document.querySelector('svg');svg.style.maxWidth='1760px';svg.style.width='1760px';svg.style.height='auto';
  await document.fonts.ready;
  for (const h of ${JSON.stringify(HIGHLIGHTS)}) for (const id of h.nodes) {
    const node=document.querySelector('g.node[id*="-'+id+'-"]'); if(!node) continue;
    const r=node.getBoundingClientRect(); const ring=document.createElement('div'); ring.className='ring';
    Object.assign(ring.style,{left:(r.left-12)+'px',top:(r.top-12)+'px',width:(r.width+24)+'px',height:(r.height+24)+'px',
      animation:'hl '+(h.to-h.from)+'s linear '+h.from+'s forwards'});
    document.body.append(ring);
  }
  document.body.dataset.ready='1';
  </script></body></html>`;

// 1:55 What the chain sees: two real transactions, decoded from BSC testnet RPC.
const chain = `<!doctype html><html><head><style>${BASE_CSS}
  body{background:#101418;color:#d8dee9} h1{font-size:40px;margin:70px 120px 6px;color:#fff} .sub{margin:0 120px 34px;color:#8fbcbb;font-size:24px}
  .card{margin:0 120px 26px;background:#1a2027;border:1px solid #2c3440;border-radius:12px;padding:26px 34px;font-size:24px}
  .card h2{margin:0 0 14px;font-size:28px;color:#f0b90b} .row{display:flex;gap:18px;margin:6px 0} .k{color:#81a1c1;width:250px;flex:none}
  .v{color:#e5e9f0} .handle{color:#a3be8c} .pub{color:#ebcb8b}
  .banner{position:absolute;left:0;right:0;bottom:60px;text-align:center;font-size:54px;font-weight:bold;color:#fff;opacity:0;animation:in .6s ease-out forwards}
  .banner span{color:#f0b90b}
  </style></head><body>
  <h1>What the chain sees</h1><div class="sub">Raw transaction data from BNB Smart Chain testnet RPC, decoded</div>
  <div class="card in" style="animation-delay:.3s"><h2>UsageMeter.reportUsage · tx 0x289757a6…0c7d213d</h2>
    <div class="row"><span class="k">machineId</span><span class="v pub mono">1 (public)</span></div>
    <div class="row"><span class="k">encryptedUnits</span><span class="v handle mono">0x7176e9ed7dc7eacd04f393c2aab82c840c02e2c0700000000000000000610500</span></div>
    <div class="row"><span class="k">inputProof</span><span class="v handle mono">0x01037176e9ed7dc7eacd04f393c2aab82c840c… (zero-knowledge proof)</span></div>
    <div class="row"><span class="k">events</span><span class="v">15 · ciphertext handles only</span></div></div>
  <div class="card in" style="animation-delay:2.2s"><h2>EgePayBilling.stopSession · tx 0x6f8b8191…27045867</h2>
    <div class="row"><span class="k">sessionId</span><span class="v pub mono">1 (public)</span></div>
    <div class="row"><span class="k">events</span><span class="v">42 · FHE multiply, compare, select, transfer on handles</span></div>
    <div class="row"><span class="k">example handle</span><span class="v handle mono">0xfa90acfa6b47ad80e1c93c1bb3d98b05ccd4aede0cff00000000000000610500</span></div></div>
  <div class="banner" style="animation-delay:5.2s">No kWh · No price · No amount — <span>only ciphertexts</span></div>
  ${ready}</body></html>`;

// 2:45 Closing card with links and credits.
const closing = `<!doctype html><html><head><style>${BASE_CSS}
  body{background:#101418;color:#e5e9f0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
  .logo{font-size:120px;font-weight:bold;color:#fff} .logo span{color:#f0b90b} .tag{font-size:36px;color:#c9d1dc;margin:6px 0 60px}
  .links{font-size:34px;line-height:1.9} .links b{color:#f0b90b;font-weight:normal;display:inline-block;width:260px;text-align:right;margin-right:24px}
  .credits{position:absolute;bottom:46px;left:0;right:0;font-size:20px;color:#8a94a3;line-height:1.6}
  </style></head><body>
  <div class="logo in" style="animation-delay:.2s">Ege<span>Pay</span></div>
  <div class="tag in" style="animation-delay:.8s">Confidential EV charging payments on BNB Chain, powered by Zama FHE</div>
  <div class="links">
    <div class="in" style="animation-delay:1.8s"><b>Live demo</b>www.egerobotics.com/egepay</div>
    <div class="in" style="animation-delay:2.4s"><b>Code</b>github.com/emresensoy/egepay-bnb</div>
    <div class="in" style="animation-delay:3.0s"><b>Contracts</b>verified on BSC testnet · EgePayBilling 0xb3ae…71f6</div>
    <div class="in" style="animation-delay:3.6s"><b>Hackathon</b>BNB Privacy Hackathon · Zama track</div>
  </div>
  <div class="credits in" style="animation-delay:4.4s">Music: “Inspired” Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0<br>
    Stock footage: Pexels · Voice: synthetic (Piper TTS, LJ Speech voice) · App footage: real transactions on BNB Smart Chain testnet</div>
  ${ready}</body></html>`;

const scenes = {
  s02: await renderScene('s02-illustration', illustration, 19),
  s03: await renderScene('s03-architecture', diagram, 24),
  s07: await renderScene('s07-chain', chain, 11),
  s10: await renderScene('s10-closing', closing, 19),
};
await browser.close();

// ---------------------------------------------------------------- app segments: speed ramps and captions
// Cut points come from the cue marks record-pitch.mjs wrote, so a new take needs no edits here.
const CUES = Object.fromEntries(
  [...readFileSync(`${REC}/cues.md`, 'utf8').matchAll(/^\| (\w+) \| ([\w:]+) \| ([\d.]+) \|$/gm)].map((m) => [
    `${m[1]} ${m[2]}`,
    Number(m[3]),
  ]),
);
const cue = (name) => {
  if (!(name in CUES)) throw new Error(`cue "${name}" missing from cues.md`);
  return CUES[name];
};
// parts: [file, from, to, speed]; speed 'fill' plays the part as fast as needed to end with the segment.
// captions: [from, to, text] in segment time; box: highlight rectangle.
const APP = {
  s04: {
    parts: [
      ['owner.mp4', cue('owner register:start'), cue('owner register:start') + 9.1, 1],
      ['owner.mp4', cue('owner register:start') + 9.1, cue('owner register:done'), 6],
      ['owner.mp4', cue('owner approve:start'), cue('owner approve:start') + 3.3, 1],
      ['owner.mp4', cue('owner approve:start') + 3.3, cue('owner approve:done'), 'fill'],
    ],
    captions: [
      [0.8, 8.6, 'The tariff is encrypted in the browser before it is sent'],
      [9.2, 12.2, 'Registered on-chain: only a ciphertext handle is stored'],
      [12.5, 16.8, 'Every screen shows who can decrypt what'],
    ],
    box: { x: 1170, y: 55, w: 414, h: 745, from: 12.5, to: 16.8 },
  },
  s05: {
    parts: [
      ['driver.mp4', cue('driver deposit:start'), cue('driver deposit:start') + 3.2, 1],
      ['driver.mp4', cue('driver deposit:start') + 3.2, cue('driver deposit:done'), 6],
      ['driver.mp4', cue('driver start:start'), cue('driver start:done'), 'fill'],
    ],
    captions: [
      [0.5, 7.8, 'The deposit amount is encrypted before it leaves the browser'],
      [8.0, 11.8, 'Start charging at Depot Izmir'],
    ],
  },
  s06: {
    parts: [
      ['gateway-terminal.mp4', 0, duration(`${REC}/gateway-terminal.mp4`), 2],
      ['driver.mp4', cue('driver charging:start'), cue('driver charging:done'), 'fill'],
    ],
    captions: [
      [0.4, 8.2, 'Gateway log: readings stay on the charger, only ciphertexts go on-chain'],
      [8.7, 15.8, 'Energy decrypted live, for the driver only'],
    ],
  },
  s08: {
    parts: [['driver.mp4', cue('driver stop:start'), cue('driver stop:done'), 1]],
    captions: [
      [0.5, 6.0, 'Stop and pay'],
      [6.4, 12.4, 'cost = energy × tariff, computed on ciphertexts'],
      [12.8, 18.8, 'Decrypted in the browser with one free signature'],
    ],
  },
  s09: {
    parts: [
      ['owner.mp4', cue('owner income:done') - 3.3, cue('owner income:done'), 1],
      ['owner.mp4', cue('owner auditor:start'), cue('owner auditor:done'), 2],
      ['auditor.mp4', cue('auditor view:start'), cue('auditor view:done'), 'fill'],
    ],
    captions: [
      [0.3, 3.2, 'Owner: income and lifetime energy per charger'],
      [3.4, 7.4, 'The owner appoints an auditor'],
      [7.6, 14.8, 'Auditor: tariff visible, the earlier session is not shared'],
    ],
  },
};

function buildApp(id, spec, length) {
  const inputs = [];
  const chains = [];
  let t = 0;
  const fast = [];
  const fixed = spec.parts.reduce((sum, [, from, to, speed]) => sum + (speed === 'fill' ? 0 : (to - from) / speed), 0);
  spec.parts.forEach(([file, from, to, speed], i) => {
    // A fill part never plays slower than real time; the last frame is held instead.
    if (speed === 'fill') speed = Math.max(1, Math.round(((to - from) / Math.max(length - fixed, 0.5)) * 10) / 10);
    inputs.push('-ss', String(from), '-t', String(to - from), '-i', `${REC}/${file}`);
    chains.push(`[${i}:v]fps=${FPS},scale=${W}:${H},setsar=1,setpts=(PTS-STARTPTS)/${speed}[p${i}]`);
    const out = (to - from) / speed;
    if (speed >= 3) fast.push([t, t + out, speed]);
    t += out;
  });
  const concat = `${spec.parts.map((_, i) => `[p${i}]`).join('')}concat=n=${spec.parts.length}:v=1:a=0[cat]`;
  const overlays = [];
  spec.captions.forEach(([from, to, text], i) => {
    const file = `${WORK}/${id}-cap${i}.txt`;
    writeFileSync(file, text);
    overlays.push(
      `drawtext=fontfile=${BOLD}:textfile=${file}:expansion=none:fontsize=34:fontcolor=white:box=1:boxcolor=0x101418@0.85:` +
        `boxborderw=14:x=(w-text_w)/2:y=h-text_h-22:enable='between(t,${from},${to})'`,
    );
  });
  for (const [from, to, speed] of fast) {
    const file = `${WORK}/${id}-fast${from.toFixed(1)}.txt`;
    writeFileSync(file, `fast-forward ${speed}×`);
    overlays.push(
      `drawtext=fontfile=${BOLD}:textfile=${file}:expansion=none:fontsize=28:fontcolor=white:box=1:boxcolor=0xd93025@0.85:` +
        `boxborderw=12:x=w-text_w-50:y=40:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'`,
    );
  }
  if (spec.box) {
    const b = spec.box;
    overlays.push(
      `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=0xf0b90b:t=7:enable='between(t,${b.from},${b.to})'`,
    );
  }
  const filter = [
    ...chains,
    concat,
    `[cat]tpad=stop_mode=clone:stop_duration=${length},trim=duration=${length},${overlays.join(',')},format=yuv420p[v]`,
  ].join(';');
  const out = `${WORK}/${id}.mp4`;
  ffmpeg([...inputs, '-filter_complex', filter, '-map', '[v]', '-r', String(FPS), '-t', String(length), ...ENC, out]);
  console.log(`segment ${id}: ${t.toFixed(1)} s of footage in ${length} s`);
  return out;
}

const videos = SEGMENTS.map(({ id, length }) => {
  if (id === 's01') {
    const out = `${WORK}/s01.mp4`;
    ffmpeg([
      '-i',
      `${MEDIA}/opening.mp4`,
      '-an',
      '-vf',
      `fps=${FPS},trim=duration=${length},format=yuv420p`,
      ...ENC,
      out,
    ]);
    return out;
  }
  if (scenes[id]) return scenes[id];
  return buildApp(id, APP[id], length);
});

// ---------------------------------------------------------------- concat, voice, music
const list = `${WORK}/segments.txt`;
writeFileSync(list, videos.map((v) => `file '${v}'`).join('\n'));
const silent = `${WORK}/silent.mp4`;
ffmpeg([
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  list,
  '-vf',
  `fade=t=in:st=0:d=0.6,fade=t=out:st=${TOTAL - 1.2}:d=1.2`,
  ...ENC,
  silent,
]);

const voiceInputs = SEGMENTS.flatMap(({ id }) => ['-i', `${TTS}/${id}.wav`]);
const delays = SEGMENTS.map(
  ({ start, voiceAt }, i) =>
    `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round((start + voiceAt) * 1000)}[v${i}]`,
);
const music = SEGMENTS.length;
const audioFilter = [
  ...delays,
  `${SEGMENTS.map((_, i) => `[v${i}]`).join('')}amix=inputs=${SEGMENTS.length}:normalize=0,apad=whole_dur=${TOTAL + 5},` +
    `loudnorm=I=-16:TP=-2:LRA=7,pan=stereo|c0=c0|c1=c0,asplit=2[voice][key]`,
  `[${music}:a]atrim=0:${TOTAL + 5},asetpts=PTS-STARTPTS,aresample=48000,loudnorm=I=-22:TP=-3:LRA=11,` +
    `afade=t=in:st=0:d=1.5,afade=t=out:st=${TOTAL - 4}:d=4[bed]`,
  `[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[ducked]`,
  `[voice][ducked]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9,atrim=0:${TOTAL}[a]`,
].join(';');
const audio = `${WORK}/audio.m4a`;
ffmpeg([
  ...voiceInputs,
  '-i',
  `${MEDIA}/music/Inspired.mp3`,
  '-filter_complex',
  audioFilter,
  '-map',
  '[a]',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  '-ar',
  '48000',
  audio,
]);

const final = `${MEDIA}/egepay-pitch.mp4`;
ffmpeg([
  '-i',
  silent,
  '-i',
  audio,
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'copy',
  '-c:a',
  'copy',
  '-shortest',
  '-movflags',
  '+faststart',
  final,
]);

// ---------------------------------------------------------------- subtitles from the narration
const stamp = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const display = (text) =>
  text
    .replace(/F H E V M/g, 'FHEVM')
    .replace(/F H E/g, 'FHE')
    .replace(/B N B/g, 'BNB')
    .replace(/E R C seventy-nine eighty-four/g, 'ERC-7984')
    .replace(/kilowatt hours/g, 'kWh')
    .replace(/Eggeh Pay/g, 'EgePay');
writeFileSync(
  `${MEDIA}/egepay-pitch.srt`,
  SEGMENTS.map(
    ({ id, start, voiceAt, voice }, i) =>
      `${i + 1}\n${stamp(start + voiceAt)} --> ${stamp(start + voiceAt + voice)}\n${display(narration[id])}\n`,
  ).join('\n'),
);
console.log(`done: ${final} (${duration(final).toFixed(1)} s)`);
