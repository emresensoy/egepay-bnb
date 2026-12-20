// The whole EgePay flow through the web app, against a local Hardhat node:
//
//   npm run chain -w contracts            # terminal 1
//   npm run deploy:localhost -w contracts
//   npm run e2e -w web
//
// Each role gets its own browser context with an injected wallet that forwards to the node, which holds the
// Hardhat development keys and signs for them. The gateway step runs the real gateway CLI.
import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';
import { formatUnits, parseEther, parseUnits, toHex, type Address } from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';

const RPC = 'http://127.0.0.1:8545';
const HARDHAT_MNEMONIC = 'test test test test test test test test test test test junk';
const devAddress = (index: number): Address => mnemonicToAccount(HARDHAT_MNEMONIC, { addressIndex: index }).address;

const OWNER = devAddress(1);
const DRIVER = devAddress(2);
const AUDITOR = devAddress(3);

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = (await response.json()) as { result?: unknown; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

/** Opens the app as `account`, connects the injected wallet and signs the decryption permit. */
async function openAs(browser: Browser, account: Address): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(
    ({ account, rpcUrl }) => {
      const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
      const ethereum = {
        isMetaMask: true,
        async request({ method, params }: { method: string; params?: unknown[] }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
          if (method === 'eth_chainId') return '0x7a69';
          if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
          if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
          const response = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params: params ?? [] }),
          });
          const body = await response.json();
          if (body.error) throw Object.assign(new Error(body.error.message), body.error);
          return body.result;
        },
        on(event: string, listener: (...args: unknown[]) => void) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)?.add(listener);
        },
        removeListener(event: string, listener: (...args: unknown[]) => void) {
          listeners.get(event)?.delete(listener);
        },
      };
      Object.defineProperty(window, 'ethereum', { value: ethereum });
    },
    { account, rpcUrl: RPC },
  );
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await page.getByRole('button', { name: 'Unlock my encrypted values' }).click();
  await expect(page.getByRole('button', { name: 'Unlock my encrypted values' })).toBeHidden();
  return page;
}

function gatewayCli(...args: string[]): void {
  execFileSync(process.execPath, ['src/cli.ts', ...args, '--network', 'localhost'], {
    cwd: new URL('../../gateway/', import.meta.url),
    stdio: 'inherit',
  });
}

test('owner, driver, gateway and auditor run a charging session end to end', async ({ browser }) => {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
  const gateway = privateKeyToAccount(process.env.GATEWAY_PRIVATE_KEY as `0x${string}`).address;
  await rpc('hardhat_setBalance', [gateway, toHex(parseEther('10'))]);
  const label = `Depot ${String(Date.now())}`;

  // Owner registers a charge point with an encrypted tariff and approves the driver.
  const owner = await openAs(browser, OWNER);
  await owner.getByLabel('Label (public)').fill(label);
  await owner.getByLabel('Gateway address (public)').fill(gateway);
  await owner.getByLabel(/Tariff in cUSD per kWh/).fill('0.30');
  await owner.getByRole('button', { name: 'Encrypt tariff and register' }).click();
  await expect(owner.getByText('Register charge point: done')).toBeVisible();
  const ownerCard = owner.locator('article', { hasText: label });
  await expect(ownerCard).toContainText('0.3 cUSD/kWh');
  const id = /#(\d+)/.exec(await ownerCard.locator('h3').innerText())?.[1];
  expect(id).toBeDefined();
  await ownerCard.getByPlaceholder('driver address').fill(DRIVER);
  await ownerCard.getByRole('button', { name: 'Approve' }).click();
  await expect(ownerCard.getByText('Approve driver: done')).toBeVisible();

  // Driver mints test cUSD, funds escrow and starts charging.
  const driver = await openAs(browser, DRIVER);
  await driver.getByRole('button', { name: 'Driver / fleet' }).click();
  await driver.getByRole('button', { name: 'Mint 100 test cUSD' }).click();
  await expect(driver.getByText('Get 100 test cUSD: done')).toBeVisible();
  await driver.getByRole('button', { name: 'Encrypt and deposit' }).click();
  await expect(driver.getByText('Deposit to escrow: done')).toBeVisible();
  const driverCard = driver.locator('article', { hasText: label });
  await expect(driverCard).toContainText('0.3 cUSD/kWh');
  await driverCard.getByRole('button', { name: 'Start charging' }).click();
  await expect(driverCard.getByText('Start charging: done')).toBeVisible();

  // The charger's gateway reports 1 kWh, encrypted.
  gatewayCli('report', id as string, '1000');

  const row = driver.locator('table.sessions tr', { hasText: label });
  await expect(row).toContainText('1 kWh');
  await row.getByRole('button', { name: 'Stop and pay' }).click();
  await expect(row).toContainText('0.3 cUSD'); // cost = 0.30 cUSD/kWh x 1 kWh
  await expect(row).toContainText('0 cUSD'); // nothing unpaid

  // Owner sees the income and lifetime energy of the charge point.
  await owner.reload();
  await owner.getByRole('button', { name: 'Unlock my encrypted values' }).waitFor({ state: 'hidden' });
  const card = owner.locator('article', { hasText: label });
  await expect(card.locator('dt:text("Income") + dd')).toHaveText('0.3 cUSD');
  await expect(card.locator('dt:text("Lifetime energy") + dd')).toHaveText('1 kWh');

  // Second session draws more energy than the escrow holds: settlement pays nothing and records the debt,
  // and a retry after a top-up pays it.
  const escrowCell = driver.locator('dt:text("Escrow") + dd');
  await expect(escrowCell).toHaveText(/^[\d.]+ cUSD$/);
  const escrow = parseUnits((await escrowCell.innerText()).replace(' cUSD', ''), 6);
  const energyWh = escrow / 300n + 1000n;
  const cost = energyWh * 300n;
  await driverCard.getByRole('button', { name: 'Start charging' }).click();
  const latest = driver.locator('table.sessions tbody tr').first();
  await expect(latest).toContainText('live');
  gatewayCli('report', id as string, String(energyWh));
  await expect(latest).toContainText(`${formatUnits(energyWh, 3)} kWh`);
  await latest.getByRole('button', { name: 'Stop and pay' }).click();
  await expect(latest.locator('td').nth(6)).toHaveText(`${formatUnits(cost, 6)} cUSD`);
  await expect(escrowCell).toHaveText(`${formatUnits(escrow, 6)} cUSD`);
  await driver.getByRole('button', { name: 'Encrypt and deposit' }).click();
  await expect(escrowCell).toHaveText(`${formatUnits(escrow + 10_000_000n, 6)} cUSD`);
  await latest.getByRole('button', { name: 'Retry payment' }).click();
  await expect(latest.locator('td').nth(6)).toHaveText('0 cUSD');
  await expect(latest.getByRole('button', { name: 'Retry payment' })).toBeHidden();
  await expect(escrowCell).toHaveText(`${formatUnits(escrow + 10_000_000n - cost, 6)} cUSD`);

  // Auditor appointed after the session: the tariff is shared at once, earlier totals are not.
  await card.getByPlaceholder('auditor address').fill(AUDITOR);
  await card.getByRole('button', { name: 'Set auditor' }).click();
  await expect(card.getByText('Set auditor: done')).toBeVisible();
  const auditor = await openAs(browser, AUDITOR);
  await auditor.getByRole('button', { name: 'Auditor' }).click();
  const audited = auditor.locator('article', { hasText: label });
  await expect(audited.locator('dt:text("Tariff") + dd')).toHaveText('0.3 cUSD/kWh');
  await expect(audited.locator('dt:text("Income") + dd')).toHaveText('not shared with you');

  // Screenshots of each role for review (test-results/ is not committed).
  for (const [name, page] of [
    ['owner', owner],
    ['driver', driver],
    ['auditor', auditor],
  ] as const) {
    await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
  }
});
