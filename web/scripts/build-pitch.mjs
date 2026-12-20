// Assembles the 3-minute pitch video from the recordings (record-pitch.mjs), the opening shot and music
// (docs/video/make-opening.sh) and the synthetic narration (docs/video/narration.txt, rendered with Piper).
//
//   node web/scripts/build-pitch.mjs
//
// Output (git-ignored): media/egepay-pitch.mp4 and media/egepay-pitch.srt.
import {
  BASE_CSS,
  MEDIA,
  REC,
  ROOT,
  assemble,
  buildApp,
  chainScene,
  closingScene,
  cue,
  duration,
  narrate,
  renderScenes,
  timeline,
  trimClip,
} from './video-lib.mjs';

const voice = narrate(`${ROOT}docs/video/narration.txt`);
// Each segment: length in seconds and where the voice starts within it.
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
const TOTAL = timeline(SEGMENTS, voice);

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

const scenes = await renderScenes([
  ['s02-illustration', illustration, 19],
  ['s03-architecture', diagram, 24],
  ['s07-chain', chainScene, 11],
  [
    's10-closing',
    closingScene(
      'Music: “Inspired” Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0<br>' +
        'Stock footage: Pexels · Voice: synthetic (Piper TTS, LJ Speech voice) · App footage: real transactions on BNB Smart Chain testnet',
    ),
    19,
  ],
]);

// ---------------------------------------------------------------- app segments: speed ramps and captions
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

const SCENE = { s02: 's02-illustration', s03: 's03-architecture', s07: 's07-chain', s10: 's10-closing' };
const videos = SEGMENTS.map(({ id, length }) => {
  if (id === 's01') return trimClip(id, `${MEDIA}/opening.mp4`, length);
  if (SCENE[id]) return scenes[SCENE[id]];
  return buildApp(id, APP[id], length);
});

assemble({ name: 'egepay-pitch', segments: SEGMENTS, videos, voice, total: TOTAL });
