# EgePay web app

Next.js 16, wagmi 3 and `@zama-fhe/react-sdk`, with one tab per role:

- **Charge-point owner:**
  - Registers charge points with a tariff encrypted in the browser.
  - Approves drivers and sets an auditor.
  - Changes the tariff.
  - Reads lifetime energy, income and session amounts.
- **Driver / fleet:**
  - Gets test cUSD.
  - Deposits to and withdraws from escrow (amounts encrypted in the browser).
  - Starts and stops charging.
  - Reads their own energy, cost and unpaid debt, and retries a payment once they have topped up escrow.
- **Auditor:** reads the values an owner shared while the auditor was appointed.

Every tab shows the same panel: which values are encrypted and who can decrypt them, with the current role
highlighted.

Encrypted values stay hidden until the user signs a decryption permit. The permit costs no gas and covers the three
EgePay contracts and the token. After that, each value shows its cleartext, or "not shared with you" when the
contract never granted this account access.

## Run locally

```bash
npm run chain -w contracts            # terminal 1: Hardhat node with the cleartext FHEVM stack
npm run deploy:localhost -w contracts # writes deployments/localhost.json
npm run dev -w web                    # http://localhost:3000
```

Point a browser wallet at `http://127.0.0.1:8545` (chain 31337) and import Hardhat development accounts. Their keys
are public, so use them only on this local chain.

The build reads contract addresses from `deployments/*.json`. A network without a deployment file shows as "not
deployed". After the contracts change, run `npm run compile && npm run abi -w web` to regenerate `src/lib/abi.ts`.

## End-to-end test

```bash
npm run e2e -w web
```

Playwright needs the Hardhat node and the local deployment from the previous section. The test builds the app and
opens one browser context per role, each with an injected wallet that the node signs for. It runs this sequence:

1. The owner registers a charge point and approves a driver.
2. The driver mints test cUSD, deposits to escrow and starts charging.
3. The gateway CLI reports 1 kWh, and the driver stops and pays.
4. A second session goes over the escrow. The debt is recorded, and a top-up plus a retry pays it.
5. An auditor appointed afterwards sees the tariff but not the earlier income.

To use an already installed Chromium build, set `PLAYWRIGHT_CHROMIUM_PATH`.

## Publish

The public demo is a static export served by nginx at https://www.egerobotics.com/egepay/. On the web server, run
this from the repository root:

```bash
web/deploy/publish.sh   # build:static (base path /egepay, BSC testnet only) and rsync to /var/www/egepay
```

`deploy/nginx-egepay.conf` is installed as `/etc/nginx/snippets/egepay.conf` and included from the
`www.egerobotics.com` server block. It also sets the security headers that `next start` sets in development.
The public testnet relayer needs no API key, so the app talks to it directly and needs no server routes or
environment variables. `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` optionally replaces the BSC testnet RPC.

Cross-origin isolation headers (COOP/COEP) are not set. The SDK documents them as optional: they only enable
multi-threaded WASM, and they break some wallet pop-ups.
