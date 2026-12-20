// Assembles the demo video: the whole EgePay flow from the recordings (record-pitch.mjs), step by step, with the
// synthetic narration in docs/video/narration-demo.txt and a quiet music bed. The pitch is build-pitch.mjs.
//
//   node web/scripts/build-demo.mjs
//
// Output (git-ignored): media/egepay-demo.mp4 and media/egepay-demo.srt.
import {
  BASE_CSS,
  ROOT,
  assemble,
  buildApp,
  chainScene,
  closingScene,
  cue,
  narrate,
  ready,
  renderScenes,
  timeline,
} from './video-lib.mjs';

const voice = narrate(`${ROOT}docs/video/narration-demo.txt`);
// Without a length, a segment lasts as long as its narration plus a pause.
const SEGMENTS = [
  { id: 'd01', voiceAt: 1.2 },
  { id: 'd02', voiceAt: 0.5 },
  { id: 'd03', voiceAt: 0.5 },
  { id: 'd04', voiceAt: 0.5 },
  { id: 'd05', voiceAt: 0.5 },
  { id: 'd06', voiceAt: 0.5 },
  { id: 'd07', voiceAt: 0.5 },
  { id: 'd08', voiceAt: 0.5 },
  { id: 'd09', voiceAt: 0.6 },
  { id: 'd10', voiceAt: 0.4 },
  { id: 'd11', voiceAt: 0.5 },
  { id: 'd12', voiceAt: 0.8, length: 16 },
];
const TOTAL = timeline(SEGMENTS, voice);
const lengthOf = (id) => SEGMENTS.find((s) => s.id === id).length;

const title = `<!doctype html><html><head><style>${BASE_CSS}
  body{background:#101418;color:#e5e9f0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
  .logo{font-size:110px;font-weight:bold;color:#fff} .logo span{color:#f0b90b} .demo{font-size:44px;color:#c9d1dc;margin:4px 0 60px}
  .roles{display:flex;gap:30px} .role{border:2px solid #2c3440;background:#1a2027;border-radius:14px;padding:22px 34px;font-size:30px}
  .role b{display:block;color:#f0b90b;font-size:22px;margin-bottom:6px;font-weight:normal}
  .net{margin-top:56px;font-size:26px;color:#8fbcbb}
  </style></head><body>
  <div class="logo in" style="animation-delay:.2s">Ege<span>Pay</span></div>
  <div class="demo in" style="animation-delay:.6s">Product demo</div>
  <div class="roles">
    <div class="role in" style="animation-delay:5.2s"><b>wallet 1</b>Charge-point owner</div>
    <div class="role in" style="animation-delay:6.0s"><b>wallet 2</b>Driver / fleet</div>
    <div class="role in" style="animation-delay:6.8s"><b>wallet 3</b>Auditor</div>
  </div>
  <div class="net in" style="animation-delay:1.6s">Live on BNB Smart Chain testnet · real transactions, nothing mocked</div>
  ${ready}</body></html>`;

const scenes = await renderScenes([
  ['d01-title', title, lengthOf('d01')],
  ['d09-chain', chainScene, lengthOf('d09')],
  [
    'd12-closing',
    closingScene(
      'Music: “Inspired” Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0<br>' +
        'Voice: synthetic (Piper TTS, LJ Speech voice) · App footage: real transactions on BNB Smart Chain testnet',
    ),
    lengthOf('d12'),
  ],
]);

// Each app step as a function of the segment length. parts: [file, from, to, speed], one 'fill' part at most.
const END = 9999;
const APP = {
  d02: () => ({
    parts: [
      ['owner.mp4', cue('owner unlocked'), cue('owner register:start') + 9.1, 1],
      ['owner.mp4', cue('owner register:start') + 9.1, cue('owner register:done'), 'fill'],
    ],
    captions: [[0.3, END, 'Owner · registers a charge point; the tariff is encrypted in the browser']],
  }),
  d03: (length) => ({
    parts: [
      ['owner.mp4', cue('owner approve:start'), cue('owner approve:done'), 'fill'],
      ['owner.mp4', cue('owner panel:start'), cue('owner panel:done'), 1],
    ],
    captions: [[0.3, END, 'Owner · approves a driver']],
    box: { x: 1170, y: 55, w: 414, h: 745, from: Math.max(0, length - 6), to: END },
  }),
  d04: () => ({
    parts: [
      ['driver.mp4', cue('driver unlock'), cue('driver unlocked'), 1],
      ['driver.mp4', cue('driver faucet:start'), cue('driver faucet:done'), 'fill'],
    ],
    captions: [[0.3, END, 'Driver · unlocks own values, mints and wraps test USDC']],
  }),
  d05: () => ({
    parts: [
      ['driver.mp4', cue('driver deposit:start'), cue('driver deposit:start') + 3.2, 1],
      ['driver.mp4', cue('driver deposit:start') + 3.2, cue('driver deposit:done'), 'fill'],
      ['driver.mp4', cue('driver start:start'), cue('driver start:done'), 1],
    ],
    captions: [[0.3, END, 'Driver · encrypted deposit into escrow, then start charging']],
  }),
  d06: () => ({
    parts: [['gateway-terminal.mp4', 0, 16.5, 'fill']],
    captions: [[0.3, END, 'Gateway · encrypts every meter reading before it goes on-chain']],
  }),
  d07: () => ({
    parts: [['driver.mp4', cue('driver charging:start'), cue('driver charging:done'), 'fill']],
    captions: [[0.3, END, 'Driver · energy decrypted live, for the driver only']],
  }),
  d08: () => ({
    parts: [['driver.mp4', cue('driver stop:start'), cue('driver stop:done') + 1, 'fill']],
    captions: [[0.3, END, 'Driver · stop and pay: cost = energy × tariff, computed with FHE']],
  }),
  d10: () => ({
    parts: [['owner.mp4', cue('owner income:start'), cue('owner income:done'), 'fill']],
    captions: [[0.3, END, 'Owner · income and lifetime energy per charger']],
  }),
  d11: () => ({
    parts: [
      ['owner.mp4', cue('owner auditor:start'), cue('owner auditor:done'), 2],
      ['auditor.mp4', cue('auditor view:start'), cue('auditor view:done'), 'fill'],
    ],
    captions: [
      [0.3, (cue('owner auditor:done') - cue('owner auditor:start')) / 2, 'Owner · appoints an auditor'],
      [
        (cue('owner auditor:done') - cue('owner auditor:start')) / 2,
        END,
        'Auditor · tariff visible, the earlier session is not shared',
      ],
    ],
  }),
};

const SCENE = { d01: 'd01-title', d09: 'd09-chain', d12: 'd12-closing' };
const videos = SEGMENTS.map(({ id, length }) =>
  SCENE[id] ? scenes[SCENE[id]] : buildApp(id, APP[id](length), length),
);

assemble({ name: 'egepay-demo', segments: SEGMENTS, videos, voice, total: TOTAL, musicLufs: -27 });
