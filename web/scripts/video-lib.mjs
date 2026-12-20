// Shared pieces of the pitch and demo video builds (build-pitch.mjs, build-demo.mjs): Piper narration, HTML scenes
// rendered frame by frame, app segments cut from the recordings at their cue marks, and the final mix.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { chromium } from '@playwright/test';

export const ROOT = new URL('../../', import.meta.url).pathname;
export const MEDIA = `${ROOT}media`;
export const REC = `${MEDIA}/recordings`;
const TTS = `${MEDIA}/tts`;
export const WORK = `${MEDIA}/build`;
const FPS = 30;
const W = 1920;
const H = 1080;
const BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high'];
mkdirSync(WORK, { recursive: true });

export const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
export const duration = (file) =>
  Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
      encoding: 'utf8',
    }),
  );

// ---------------------------------------------------------------- narration
// A narration file has one segment per line, `<id>|<text>`, spelled for the voice. Each line is rendered once;
// the WAV name carries a hash of the text, so an edited line is rendered again.
export function narrate(file) {
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('|'));
  const voice = {};
  for (const [id, text] of lines) {
    const wav = `${TTS}/${id}-${createHash('sha1').update(text).digest('hex').slice(0, 10)}.wav`;
    if (!existsSync(wav))
      execFileSync(
        `${ROOT}.venv/bin/piper`,
        ['-m', `${TTS}/en_US-ljspeech-high.onnx`, '--length-scale', '1.05', '--sentence-silence', '0.25', '-f', wav],
        { input: text, stdio: ['pipe', 'ignore', 'ignore'] },
      );
    voice[id] = { text, wav, length: duration(wav) };
  }
  return voice;
}

// Segments: { id, length?, voiceAt }. Without a length, a segment lasts as long as its narration plus a pause.
export function timeline(segments, voice) {
  let clock = 0;
  for (const segment of segments) {
    const spoken = voice[segment.id];
    if (!spoken) throw new Error(`${segment.id}: no narration`);
    segment.voice = spoken.length;
    segment.length ??= Math.ceil(segment.voiceAt + spoken.length + 1.2);
    if (segment.voiceAt + segment.voice > segment.length - 0.2)
      throw new Error(`${segment.id}: narration (${segment.voice.toFixed(1)} s) does not fit in ${segment.length} s`);
    segment.start = clock;
    clock += segment.length;
  }
  console.log(`timeline ${clock} s`);
  return clock;
}

// ---------------------------------------------------------------- HTML scenes
export const BASE_CSS = `
  *{box-sizing:border-box} body{margin:0;width:${W}px;height:${H}px;background:#f5f6f8;color:#14171c;
  font-family:'DejaVu Sans',sans-serif;overflow:hidden}
  .in{opacity:0;animation:in .6s ease-out forwards} @keyframes in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
  .mono{font-family:'DejaVu Sans Mono',monospace}`;
export const ready = `<script>document.fonts.ready.then(()=>document.body.dataset.ready='1')</script>`;

// Renders an HTML page to video by stepping its CSS animations frame by frame.
export async function renderScenes(scenes) {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
  const out = {};
  for (const [name, html, seconds] of scenes) {
    const file = `${WORK}/${name}.mp4`;
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60_000 });
    await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
    const encoder = spawn(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', ...ENC, file],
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
    out[name] = file;
  }
  await browser.close();
  return out;
}

// What the chain sees: two real transactions of the e2e:testnet run, decoded from BSC testnet RPC.
export const chainScene = `<!doctype html><html><head><style>${BASE_CSS}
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

// Closing card with links; credits differ per video.
export const closingScene = (credits) => `<!doctype html><html><head><style>${BASE_CSS}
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
  <div class="credits in" style="animation-delay:4.4s">${credits}</div>
  ${ready}</body></html>`;

// ---------------------------------------------------------------- app segments
// Cut points come from the cue marks record-pitch.mjs wrote, so a new take needs no edits.
const CUES = Object.fromEntries(
  [...readFileSync(`${REC}/cues.md`, 'utf8').matchAll(/^\| (\w+) \| ([\w:]+) \| ([\d.]+) \|$/gm)].map((m) => [
    `${m[1]} ${m[2]}`,
    Number(m[3]),
  ]),
);
export const cue = (name) => {
  if (!(name in CUES)) throw new Error(`cue "${name}" missing from cues.md`);
  return CUES[name];
};

// spec.parts: [file, from, to, speed]; speed 'fill' plays the part as fast as needed to end with the segment.
// spec.captions: [from, to, text] in segment time; spec.box: a highlight rectangle.
export function buildApp(id, spec, length) {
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
    `[cat]tpad=stop_mode=clone:stop_duration=${length},trim=duration=${length}${overlays.map((o) => `,${o}`).join('')},format=yuv420p[v]`,
  ].join(';');
  const out = `${WORK}/${id}.mp4`;
  ffmpeg([...inputs, '-filter_complex', filter, '-map', '[v]', '-r', String(FPS), '-t', String(length), ...ENC, out]);
  console.log(`segment ${id}: ${t.toFixed(1)} s of footage in ${length} s`);
  return out;
}

// A clip of an existing video, trimmed to the segment, without audio.
export function trimClip(id, input, length) {
  const out = `${WORK}/${id}.mp4`;
  ffmpeg(['-i', input, '-an', '-vf', `fps=${FPS},trim=duration=${length},format=yuv420p`, ...ENC, out]);
  return out;
}

// ---------------------------------------------------------------- final mix and subtitles
// Joins the segment videos, lays each narration line at its segment, ducks the music under the voice and writes
// <name>.mp4 and <name>.srt to media/. musicLufs sets the music level before ducking.
export function assemble({ name, segments, videos, voice, total, musicLufs = -22 }) {
  const list = `${WORK}/${name}-segments.txt`;
  writeFileSync(list, videos.map((v) => `file '${v}'`).join('\n'));
  const silent = `${WORK}/${name}-silent.mp4`;
  ffmpeg([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    '-vf',
    `fade=t=in:st=0:d=0.6,fade=t=out:st=${total - 1.2}:d=1.2`,
    ...ENC,
    silent,
  ]);

  const voiceInputs = segments.flatMap(({ id }) => ['-i', voice[id].wav]);
  const delays = segments.map(
    ({ start, voiceAt }, i) =>
      `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round((start + voiceAt) * 1000)}[v${i}]`,
  );
  const music = segments.length;
  // Padding before loudnorm keeps the narration's tail; atrim cuts back to the picture.
  const audioFilter = [
    ...delays,
    `${segments.map((_, i) => `[v${i}]`).join('')}amix=inputs=${segments.length}:normalize=0,apad=whole_dur=${total + 5},` +
      `loudnorm=I=-16:TP=-2:LRA=7,pan=stereo|c0=c0|c1=c0,asplit=2[voice][key]`,
    `[${music}:a]atrim=0:${total + 5},asetpts=PTS-STARTPTS,aresample=48000,loudnorm=I=${musicLufs}:TP=-3:LRA=11,` +
      `afade=t=in:st=0:d=1.5,afade=t=out:st=${total - 4}:d=4[bed]`,
    `[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[ducked]`,
    `[voice][ducked]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9,atrim=0:${total}[a]`,
  ].join(';');
  const audio = `${WORK}/${name}-audio.m4a`;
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

  const final = `${MEDIA}/${name}.mp4`;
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

  const stamp = (s) => {
    const ms = Math.round(s * 1000);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  // Undo the spellings made for the voice.
  const display = (text) =>
    text
      .replace(/F H E V M/g, 'FHEVM')
      .replace(/F H E/g, 'FHE')
      .replace(/B N B/g, 'BNB')
      .replace(/U S D C/g, 'USDC')
      .replace(/E R C seventy-nine eighty-four/g, 'ERC-7984')
      .replace(/kilowatt hours?/g, 'kWh')
      .replace(/Eggeh Pay/g, 'EgePay');
  writeFileSync(
    `${MEDIA}/${name}.srt`,
    segments
      .map(
        ({ id, start, voiceAt }, i) =>
          `${i + 1}\n${stamp(start + voiceAt)} --> ${stamp(start + voiceAt + voice[id].length)}\n${display(voice[id].text)}\n`,
      )
      .join('\n'),
  );
  console.log(`done: ${final} (${duration(final).toFixed(1)} s)`);
}
