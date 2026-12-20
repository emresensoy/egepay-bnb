// Records the screen shots of the pitch video (docs/pitch-video.md) on the live demo, with real BSC testnet
// transactions: owner registers a charge point and approves the driver, the driver funds escrow and charges
// while the demo gateway service reports, then stops and pays; the owner appoints an auditor, who opens the app.
//
//   PLAYWRIGHT_CHROMIUM_PATH=... node web/scripts/record-pitch.mjs
//
// Wallets are injected. Owner, driver and auditor are fresh keys each take, so the screens show one charge point
// and one session; DEPLOYER_PRIVATE_KEY from .env sends the owner and driver their gas. No MetaMask pop-ups
// appear in these recordings.
// Output (git-ignored): media/recordings/<role>.mp4 (whole take), media/recordings/shots/*.mp4 (cut per shot),
// media/recordings/cues.md, plus the architecture diagram and the gateway terminal replay.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { chromium } from '@playwright/test';
import { createPublicClient, createWalletClient, formatEther, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = `${ROOT}media/recordings`;
const SITE = process.env.EGEPAY_SITE ?? 'https://www.egerobotics.com/egepay/';
const RPC = 'https://bsc-testnet.bnbchain.org';
const LABEL = process.env.EGEPAY_LABEL ?? 'Depot Izmir · 22 kW AC';
const VIEW = { width: 1920, height: 1080 };
const VIDEO = { width: 1920, height: 1080 };

process.loadEnvFile(`${ROOT}.env`);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/raw`, { recursive: true });
mkdirSync(`${OUT}/shots`, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const cues = [];
const runStart = Date.now();
const log = (message) => console.log(`${((Date.now() - runStart) / 1000).toFixed(0).padStart(4)} s  ${message}`);

// A visible cursor with a click ripple: headless recordings show no pointer otherwise.
function cursorScript() {
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      #rec-cursor{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;
        transform:translate(-3px,-2px);background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22'><path d='M3 2 L3 18 L7.5 14 L10.5 20.5 L13 19.5 L10 13 L16 13 Z' fill='black' stroke='white' stroke-width='1.4'/></svg>") no-repeat}
      .rec-ripple{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;
        pointer-events:none;background:rgba(240,185,11,.45);animation:rec-r .5s ease-out forwards}
      @keyframes rec-r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}`;
    document.head.append(style);
    const cursor = document.createElement('div');
    cursor.id = 'rec-cursor';
    document.body.append(cursor);
    addEventListener(
      'mousemove',
      (e) => (cursor.style.left = `${e.clientX}px`) && (cursor.style.top = `${e.clientY}px`),
      true,
    );
    addEventListener(
      'mousedown',
      (e) => {
        const ripple = document.createElement('div');
        ripple.className = 'rec-ripple';
        ripple.style.left = `${e.clientX}px`;
        ripple.style.top = `${e.clientY}px`;
        document.body.append(ripple);
        setTimeout(() => ripple.remove(), 600);
      },
      true,
    );
  });
}

async function openRole(name, privateKey, tab) {
  const signer = privateKeyToAccount(privateKey);
  const wallet = createWalletClient({ account: signer, chain: bscTestnet, transport: http(RPC) });
  const context = await browser.newContext({
    viewport: VIEW,
    recordVideo: { dir: `${OUT}/raw`, size: VIDEO },
  });
  const started = Date.now();
  const page = await context.newPage();
  page.on('pageerror', (e) => log(`${name} pageerror ${e.message}`));
  await page.exposeFunction('recWallet', async (method, params) => {
    if (method === 'eth_signTypedData_v4') {
      const data = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      const { EIP712Domain: _, ...types } = data.types;
      return signer.signTypedData({ domain: data.domain, types, primaryType: data.primaryType, message: data.message });
    }
    if (method === 'eth_sendTransaction') {
      const tx = params[0];
      return wallet.sendTransaction({
        to: tx.to,
        data: tx.data,
        value: tx.value ? BigInt(tx.value) : undefined,
        gas: tx.gas ? BigInt(tx.gas) : undefined,
      });
    }
    const response = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result;
  });
  await context.addInitScript(cursorScript);
  await context.addInitScript((account) => {
    Object.defineProperty(window, 'ethereum', {
      value: {
        isMetaMask: true,
        async request({ method, params }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
          if (method === 'eth_chainId') return '0x61';
          if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
          return window.recWallet(method, params ?? []);
        },
        on() {},
        removeListener() {},
      },
    });
  }, signer.address);

  const role = {
    name,
    page,
    context,
    address: signer.address,
    cue(label) {
      cues.push({ role: name, label, at: (Date.now() - started) / 1000 });
      log(`${name}: ${label}`);
    },
    async point(locator) {
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
      await page.waitForTimeout(350);
    },
    async click(locator) {
      await role.point(locator);
      await locator.click();
      await page.waitForTimeout(400);
    },
    async type(locator, text) {
      await role.click(locator);
      await locator.fill('');
      await locator.pressSequentially(text, { delay: 55 });
      await page.waitForTimeout(300);
    },
  };

  await page.goto(SITE);
  await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
  await page.waitForTimeout(1500);
  role.cue('open');
  await role.click(page.getByRole('button', { name: 'Connect wallet' }));
  await role.click(selectTab(page, tab));
  return role;
}

function selectTab(page, tab) {
  return page
    .getByRole('button', { name: tab, exact: true })
    .or(page.getByRole('tab', { name: tab }))
    .first();
}

async function unlock(role) {
  const button = role.page.getByRole('button', { name: 'Unlock my encrypted values' });
  role.cue('unlock');
  await role.click(button);
  await button.waitFor({ state: 'hidden', timeout: 60_000 });
  await role.page.waitForTimeout(3000);
  role.cue('unlocked');
}

async function finish(role) {
  await role.page.waitForTimeout(1500);
  role.cue('end');
  const video = role.page.video();
  await role.context.close();
  const mp4 = `${OUT}/${role.name}.mp4`;
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    await video.path(),
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'high',
    '-level',
    '4.1',
    '-movflags',
    '+faststart',
    mp4,
  ]);
  return mp4;
}

// ---------------------------------------------------------------- fresh accounts
const ownerKey = generatePrivateKey();
const driverKey = generatePrivateKey();
const auditorKey = generatePrivateKey();
const driverAddress = privateKeyToAccount(driverKey).address;
const auditorAddress = privateKeyToAccount(auditorKey).address;
{
  const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
  const funder = createWalletClient({
    account: privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY),
    chain: bscTestnet,
    transport: http(RPC),
  });
  for (const key of [ownerKey, driverKey]) {
    const hash = await funder.sendTransaction({ to: privateKeyToAccount(key).address, value: parseEther('0.01') });
    await publicClient.waitForTransactionReceipt({ hash });
  }
  const left = await publicClient.getBalance({ address: funder.account.address });
  log(`funded owner and driver with 0.01 tBNB each; deployer has ${formatEther(left)} left`);
}

// ---------------------------------------------------------------- owner: register and approve
const owner = await openRole('owner', ownerKey, 'Charge-point owner');
await unlock(owner);
const op = owner.page;
owner.cue('register:start');
await owner.type(op.getByLabel('Label (public)'), LABEL);
await owner.point(op.getByLabel('Gateway address (public)'));
await owner.point(op.locator('form .hint'));
await op.waitForTimeout(1200);
await owner.type(op.getByLabel(/Tariff in cUSD per kWh/), '0.30');
const labelled = op.locator('.card').filter({ hasText: LABEL });
const cardsBefore = await labelled.count();
await owner.click(op.getByRole('button', { name: 'Encrypt tariff and register' }));
await labelled.nth(cardsBefore).waitFor({ timeout: 180_000 });
// Earlier takes left charge points with the same label: pin this take's card by its id.
const chargePointId = (await labelled.nth(cardsBefore).innerText()).match(/#(\d+)/)[1];
const cardTitle = `#${chargePointId} ${LABEL}`;
const ownerCard = op.locator('.card').filter({ hasText: cardTitle });
log(`charge point ${chargePointId}`);
await owner.point(ownerCard);
await op.waitForTimeout(2500);
owner.cue('register:done');
owner.cue('approve:start');
await owner.type(ownerCard.getByPlaceholder('driver address'), driverAddress);
await owner.click(ownerCard.getByRole('button', { name: 'Approve' }));
await ownerCard.getByText(driverAddress.slice(0, 6)).first().waitFor({ timeout: 180_000 });
await op.waitForTimeout(1500);
owner.cue('approve:done');
owner.cue('panel:start');
const panel = op.locator('.confidentiality');
await owner.point(panel.locator('table'));
await op.mouse.move(VIEW.width - 260, 330, { steps: 30 });
await op.waitForTimeout(1500);
await op.mouse.move(VIEW.width - 260, 560, { steps: 40 });
await op.waitForTimeout(2500);
owner.cue('panel:done');

// ---------------------------------------------------------------- driver: fund, charge, stop and pay
const driver = await openRole('driver', driverKey, 'Driver / fleet');
const dp = driver.page;
await unlock(driver);
const escrow = dp.locator('dt:text("Escrow") + dd');
await escrow.filter({ hasText: 'cUSD' }).waitFor({ timeout: 90_000 });
await driver.point(escrow);
driver.cue('faucet:start');
await driver.click(dp.getByRole('button', { name: /Mint and wrap 100 test USDC|Mint 100 test cUSD/ }));
await dp.getByText(/done/).first().waitFor({ timeout: 180_000 });
await dp.waitForTimeout(3000);
driver.cue('faucet:done');
driver.cue('deposit:start');
await driver.type(dp.locator('.panel input:not([placeholder="amount"])').first(), '10');
await driver.click(dp.getByRole('button', { name: 'Encrypt and deposit' }));
const before = await escrow.innerText();
await dp.waitForFunction(
  ([selector, text]) => {
    const el = document.evaluate(selector, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return el && el.textContent && el.textContent !== text && /cUSD/.test(el.textContent);
  },
  ['//dt[text()="Escrow"]/following-sibling::dd[1]', before],
  { timeout: 180_000 },
);
await driver.point(escrow);
await dp.waitForTimeout(2500);
driver.cue('deposit:done');

driver.cue('start:start');
const driverCard = dp.locator('.card').filter({ hasText: cardTitle });
await driver.click(driverCard.getByRole('button', { name: 'Start charging' }));
const row = dp.locator('table.sessions tbody tr').filter({ hasText: LABEL }).first();
await row.filter({ hasText: 'live' }).waitFor({ timeout: 180_000 });
const sessionStarted = new Date();
await driver.point(row);
driver.cue('start:done');
driver.cue('charging:start');
for (let i = 0; i < 3; i++) {
  const text = await row.innerText();
  await dp.waitForFunction(
    ([label, old]) => {
      const tr = [...document.querySelectorAll('table.sessions tbody tr')].find((r) => r.textContent.includes(label));
      return tr && tr.innerText !== old && /[1-9][\d.]* kWh/.test(tr.innerText);
    },
    [LABEL, text],
    { timeout: 120_000 },
  );
  log(`driver: energy ${(await row.innerText()).match(/[\d.]+ kWh/)?.[0]}`);
}
await dp.waitForTimeout(2000);
driver.cue('charging:done');
driver.cue('stop:start');
await driver.click(row.getByRole('button', { name: 'Stop and pay' }));
// Settled once both the cost and the unpaid cells show decrypted amounts.
await dp.waitForFunction(
  (label) => {
    const tr = [...document.querySelectorAll('table.sessions tbody tr')].find((r) => r.textContent.includes(label));
    const cells = tr ? [...tr.querySelectorAll('td')].map((td) => td.textContent) : [];
    return cells.length > 6 && /cUSD/.test(cells[5]) && /cUSD/.test(cells[6]) && !/decrypting/.test(tr.textContent);
  },
  LABEL,
  { timeout: 240_000 },
);
await driver.point(row.locator('td').nth(5));
await dp.waitForTimeout(2500);
await escrow.filter({ hasText: 'cUSD' }).waitFor({ timeout: 120_000 });
await driver.point(escrow);
await dp.waitForTimeout(2500);
driver.cue('stop:done');
const sessionLine = (await row.innerText()).replace(/\s+/g, ' ');
const sessionStopped = new Date();
const driverVideo = await finish(driver);

// ---------------------------------------------------------------- owner: income, appoint auditor
owner.cue('income:start');
await op.reload();
const reconnect = op.getByRole('button', { name: 'Connect wallet' });
if (await reconnect.isVisible({ timeout: 5000 }).catch(() => false)) await owner.click(reconnect);
await owner.click(selectTab(op, 'Charge-point owner'));
const refreshedCard = op.locator('.card').filter({ hasText: cardTitle });
await refreshedCard.waitFor({ timeout: 60_000 });
const unlockAgain = op.getByRole('button', { name: 'Unlock my encrypted values' });
if (await unlockAgain.isVisible()) await unlock(owner);
await refreshedCard.locator('dt:text("Income") + dd').filter({ hasText: 'cUSD' }).waitFor({ timeout: 120_000 });
await owner.point(refreshedCard.locator('dt:text("Income") + dd'));
await op.waitForTimeout(3000);
owner.cue('income:done');
owner.cue('auditor:start');
await owner.type(refreshedCard.getByPlaceholder('auditor address'), auditorAddress);
await owner.click(refreshedCard.getByRole('button', { name: 'Set auditor' }));
await refreshedCard.getByText(auditorAddress.slice(0, 6)).first().waitFor({ timeout: 180_000 });
await op.waitForTimeout(2000);
owner.cue('auditor:done');
const ownerVideo = await finish(owner);

// ---------------------------------------------------------------- auditor
const auditor = await openRole('auditor', auditorKey, 'Auditor');
await unlock(auditor);
const ap = auditor.page;
const auditorCard = ap.locator('.card').filter({ hasText: cardTitle });
await auditorCard.waitFor({ timeout: 60_000 });
await auditorCard.locator('dt:text("Tariff") + dd').filter({ hasText: 'cUSD' }).waitFor({ timeout: 120_000 });
auditor.cue('view:start');
await auditor.point(auditorCard.locator('dt:text("Tariff") + dd'));
await ap.waitForTimeout(2000);
const notShared = ap.getByText('not shared with you').first();
await notShared.waitFor({ timeout: 120_000 });
await auditor.point(notShared);
await ap.waitForTimeout(3000);
auditor.cue('view:done');
const auditorVideo = await finish(auditor);

// ---------------------------------------------------------------- architecture diagram
// A simpler layout than the README's, sized for a 1080p frame.
const mermaid = `flowchart LR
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
const diagram = await browser.newPage({ viewport: VIDEO });
await diagram.setContent(`<!doctype html><html><body style="margin:0;background:#fff;display:flex;align-items:center;
  justify-content:center;height:100vh;font-family:sans-serif"><pre class="mermaid">${mermaid.replace(/</g, '&lt;')}</pre>
  <script type="module">import m from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  m.initialize({startOnLoad:false,theme:'base',themeVariables:{primaryColor:'#fff8e1',primaryBorderColor:'#f0b90b',
  lineColor:'#555',fontSize:'26px'}});await m.run();
  const svg=document.querySelector('svg');svg.style.maxWidth='1760px';svg.style.width='1760px';svg.style.height='auto';
  document.body.dataset.done='1';</script></body></html>`);
await diagram.waitForSelector('body[data-done="1"]', { timeout: 60_000 });
await diagram.screenshot({ path: `${OUT}/architecture.png` });
await diagram.close();
log('architecture diagram rendered');

// ---------------------------------------------------------------- gateway terminal replay
const since = new Date(sessionStarted.getTime() - 60_000).toISOString().replace('T', ' ').slice(0, 19);
const until = new Date(sessionStopped.getTime() + 60_000).toISOString().replace('T', ' ').slice(0, 19);
const journal = execFileSync(
  'journalctl',
  ['-u', 'egepay-gateway', '--no-pager', '-o', 'cat', '--utc', '--since', since, '--until', until],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((line) => /session \d+/.test(line));
const sessionId = journal.map((l) => l.match(/session (\d+) on charge point/)?.[1]).find(Boolean);
const lines = journal.filter((l) => sessionId && l.includes(`session ${sessionId}`));
const terminal = await browser.newContext({ viewport: VIDEO, recordVideo: { dir: `${OUT}/raw`, size: VIDEO } });
const tp = await terminal.newPage();
await tp.setContent(`<!doctype html><html><body style="margin:0;background:#101418;color:#d8dee9;
  font:26px/1.5 'DejaVu Sans Mono',monospace;padding:60px 70px;box-sizing:border-box;height:100vh">
  <div style="color:#8fbcbb;margin-bottom:28px">egepay-demo-gateway · BNB Smart Chain testnet</div><div id="t"></div></body></html>`);
const show = (html) =>
  tp.evaluate((h) => {
    document.getElementById('t').insertAdjacentHTML('beforeend', h);
  }, html);
await tp.waitForTimeout(800);
await show('<span style="color:#a3be8c">$</span> ');
for (const ch of 'journalctl -u egepay-gateway -f') {
  await show(ch);
  await tp.waitForTimeout(45);
}
await show('<br>');
await tp.waitForTimeout(900);
for (const line of lines) {
  const html = line
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/^(\S+Z)/, '<span style="color:#81a1c1">$1</span>')
    .replace(/(\d+ Wh)/, '<span style="color:#f0b90b">$1 → encrypted</span>');
  await show(`<div>${html}</div>`);
  await tp.waitForTimeout(1600);
}
await tp.waitForTimeout(2500);
const terminalVideo = tp.video();
await terminal.close();
const terminalMp4 = `${OUT}/gateway-terminal.mp4`;
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  await terminalVideo.path(),
  '-r',
  '30',
  '-c:v',
  'libx264',
  '-crf',
  '18',
  '-pix_fmt',
  'yuv420p',
  '-profile:v',
  'high',
  '-level',
  '4.1',
  '-movflags',
  '+faststart',
  terminalMp4,
]);
log(`gateway terminal replay: ${lines.length} lines`);
await browser.close();

// ---------------------------------------------------------------- cut shots and write the cue sheet
const videos = { owner: ownerVideo, driver: driverVideo, auditor: auditorVideo };
const at = (role, label) => cues.find((c) => c.role === role && c.label === label)?.at;
const SHOTS = [
  ['0-55_owner-register', 'owner', 'register:start', 'register:done'],
  ['0-55_owner-approve', 'owner', 'approve:start', 'approve:done'],
  ['0-55_owner-panel', 'owner', 'panel:start', 'panel:done'],
  ['1-15_driver-unlock', 'driver', 'unlock', 'unlocked'],
  ['1-15_driver-faucet', 'driver', 'faucet:start', 'faucet:done'],
  ['1-15_driver-deposit', 'driver', 'deposit:start', 'deposit:done'],
  ['1-15_driver-start', 'driver', 'start:start', 'start:done'],
  ['1-35_driver-charging', 'driver', 'charging:start', 'charging:done'],
  ['2-10_driver-stop-and-pay', 'driver', 'stop:start', 'stop:done'],
  ['2-30_owner-income', 'owner', 'income:start', 'income:done'],
  ['2-30_owner-auditor', 'owner', 'auditor:start', 'auditor:done'],
  ['2-30_auditor-view', 'auditor', 'view:start', 'view:done'],
];
for (const [name, role, from, to] of SHOTS) {
  const start = Math.max(0, at(role, from) - 0.8);
  const end = at(role, to) + 0.8;
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-ss',
    start.toFixed(2),
    '-i',
    videos[role],
    '-t',
    (end - start).toFixed(2),
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'high',
    '-level',
    '4.1',
    '-an',
    '-movflags',
    '+faststart',
    `${OUT}/shots/${name}.mp4`,
  ]);
}
writeFileSync(
  `${OUT}/cues.md`,
  [
    `# Recording cues (${new Date().toISOString()})`,
    '',
    `Site: ${SITE}. Charge point: "${LABEL}". Driver session: ${sessionLine}`,
    '',
    '| Role | Cue | Time in take (s) |',
    '| --- | --- | --- |',
    ...cues.map((c) => `| ${c.role} | ${c.label} | ${c.at.toFixed(1)} |`),
    '',
    'Shots in shots/ are cut from the takes at these cues, with 0.8 s of handle on each side. Waits for',
    'encryption and confirmations are real time: speed them up in the edit.',
    '',
  ].join('\n'),
);
log(`done: ${OUT}`);
