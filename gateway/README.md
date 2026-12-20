# StePay gateway simulator

The gateway is the charge point's side of StePay. It meters delivered energy in Wh and encrypts each reading for
the `UsageMeter` contract. It then reports the encrypted handle and its input proof from its own key. Plaintext
readings never leave the process. The gateway also cannot read usage back: the meter grants the session total only
to the charge point's owner, the driver or fleet, and the auditor.

## Commands

Run from the repository root. Node 22.23.4 or newer runs the TypeScript sources directly, with no build step.

```bash
npm run gateway -w gateway -- info                     # gateway address, gas balance, contract addresses
npm run gateway -w gateway -- status 1                 # public state of machine 1
npm run gateway -w gateway -- report 1 420             # encrypt and report 420 Wh
npm run gateway -w gateway -- run 1 --interval 30      # report every 30 s from the charging simulator
some-device-bridge | npm run gateway -w gateway -- run 1 --source stdin
```

`--network localhost|bscTestnet` selects the chain; the default is `$STEPAY_NETWORK`, or `localhost` if that is
unset. Contract addresses come from `deployments/<network>.json`, which the contracts deploy script writes. The key
is `GATEWAY_PRIVATE_KEY` in the repository's `.env`. `npm run gateway -w gateway -- --help` lists every option.

| Network      | FHE                                                                     |
| ------------ | ----------------------------------------------------------------------- |
| `localhost`  | Cleartext FHEVM stack of `hardhat node`: same API, values not encrypted |
| `bscTestnet` | Real FHE: inputs encrypted locally, proven by Zama's relayer (`node()`) |

### Reporting rhythm

`run` gathers units from its source and sends one report per interval while a session is open. An idle interval
still sends an encrypted 0, so the timing of transactions does not show the charging curve or when the battery
is full. When no session is
open, readings are dropped and logged, because there is no one to bill.

When a report fails before it reaches the chain, its units are carried into the next interval. When a report was
broadcast but its receipt could not be read, its units are not resent, because double billing is worse than a gap.
Each report and each session total are clamped to 2^32 − 1 units, as in the contract.

### Sources

- `sim` (default): one EV charging session. The car plugs in at `--soc` (default 20 %) with a `--battery` kWh pack
  (default 60) on a `--power` kW charger (default 11, an AC wallbox). Power is constant up to 80 % state of charge,
  tapers to 10 % at 100 % and then stops. `--speed 60` charges one simulated minute per real second, for demos.
  `--seed` fixes the ±2 % grid noise, so a run can be repeated.
- `stdin`: one non-negative integer per line, added to the next report. Blank lines and `#` comments are skipped.
  Any other line stops the run, because a gateway must not guess at malformed readings. This is the input for a
  real device bridge.

## Local end-to-end run

```bash
npm run chain -w contracts            # terminal 1: Hardhat node with the cleartext FHEVM stack
npm run deploy:localhost -w contracts # terminal 2: writes deployments/localhost.json
npm run e2e:local -w gateway
```

The script registers a charge point with an encrypted tariff (0.30 cUSD per kWh). It then funds the fleet's escrow
and starts a session. It then
drives this CLI with `report`, `run --source stdin` and `run`, and stops the session. It checks four things:

- `cost = usage × price`.
- The escrow went down by the cost.
- The owner's income went up by the cost.
- The gateway is refused (`NotEntitledError`) when it tries to decrypt usage or cost.

The SDK's `hardhat` chain preset still carries the gateway chain ID and verifying contracts of the older local stack.
`src/network.ts` overrides them with the values of `@fhevm/host-contracts-cleartext` 0.14.2, the stack that
`hardhat node` deploys.

## BSC testnet end-to-end run

```bash
npm run deploy:bscTestnet -w contracts # writes deployments/bsc-testnet.json
npm run e2e:testnet -w gateway
```

The run uses the deployed contracts, Zama's cUSDCMock and the public relayer. The roles are:

- `DEPLOYER_PRIVATE_KEY` is the owner.
- `GATEWAY_PRIVATE_KEY` is the gateway.
- `DRIVER_PRIVATE_KEY` is the driver. The deployer tops up its gas when it runs low.
- A fresh key each run is the auditor. Decrypting needs a signature, not gas.

Steps:

1. The owner registers a charge point with an encrypted tariff, approves the driver and appoints the auditor.
2. The driver mints test USDC and wraps it into cUSDCMock.
3. The driver deposits encrypted escrow and starts charging.
4. This CLI reports 1.5 kWh.
5. The driver stops the session, and the cost settles from escrow.

The script then checks:

- The driver's energy, cost, debt and escrow.
- The owner's income.
- The auditor's reads of cost and income.
- The gateway is refused when it tries to decrypt.

First run, 2026-12-20: about 90 s in all. Each encryption took about 6 s through the relayer and each transaction
about 5 s to confirm.

With the relayer transport, `@zama-fhe/sdk` 3.9.2 keeps threads running after `sdk.terminate()`, so the CLI and the
script end with an explicit `process.exit`.

## Demo gateway service

`serve` runs the gateway for the live demo, so visitors can try the whole flow without the CLI:

```bash
npm run gateway -w gateway -- serve --network bscTestnet
```

On every tick (default 20 s), the service does the following:

1. It scans `StePayBilling` for new sessions. It picks up each open session whose charge point names this gateway.
2. For each such session, it reports a simulated EV charge (11 kW, sped up 30×). The battery size and state of
   charge vary per session.
3. When the driver or the owner stops a session, it stops metering that session.

Limits that keep visitors from draining the gateway's gas:

- **Session age.** A session older than `--max-minutes` (default 10) gets no more reports. The age comes from the
  session's on-chain start time, so a restart cannot reset it.
- **Gas balance.** Reporting pauses while the gas balance is below `--min-balance` (default 0.01 BNB).

A report costs about 600k gas, so a 10-minute demo session costs under 0.002 tBNB.

On the demo server the service runs as a systemd unit, [`deploy/stepay-gateway.service`](deploy/stepay-gateway.service):

```bash
cp gateway/deploy/stepay-gateway.service /etc/systemd/system/
systemctl enable --now stepay-gateway
journalctl -u stepay-gateway -f
```

The web app prefills this gateway's address in the register form (`demoGateway` in `web/src/lib/networks.ts`).

## Hardware path: energy meter, ESP32, charge-point controller

The simulator stands in for this chain, which is not built in this repository:

```text
charge point (AC wallbox or DC charger) with a certified energy meter (S0 pulse output or Modbus)
  → ESP32: counts S0 pulses or reads the meter's energy register, signs each reading with a secure element
  → charge-point controller (embedded Linux board, the one that runs OCPP): checks the signature, runs this gateway
  → encrypted reading + input proof → UsageMeter on BNB Smart Chain
```

Each device does a different part of the work:

- **The meter is the source of truth.** Billing must come from a calibrated meter (MID in the EU), not from the
  charger's own current estimate. An S0 output gives a fixed number of pulses per kWh. With Modbus, the reading is
  the meter's cumulative energy register, and the gateway reports the difference since the last reading.
- **The ESP32 counts and signs, but does not encrypt.** FHE input encryption needs the network's public key (tens
  of MB) and a zero-knowledge proof of the ciphertext. Both are far beyond an MCU. A secure element (for example
  ATECC608) holds the device key, so a reading can be traced to the meter interface that produced it.
- **The charge-point controller encrypts and submits.** It already runs Linux and has network access for OCPP, so
  it can host the gateway process and its key. It feeds verified readings into `run --source stdin`. A controller
  that cannot run Node can use the Zama SDK's Rust client instead, which talks to a local SDK daemon.
- **Existing chargers need no new hardware.** A bridge can take the meter values that an OCPP charger already sends
  (`MeterValues`, `Energy.Active.Import.Register`) and pipe the difference per interval into `run --source stdin`.
  The operator's backend then sees plaintext, as it does today; the chain and everyone reading it do not.
- **The contract still trusts the gateway key, not the ESP32.** `reportUsage` accepts only the gateway registered
  for the charge point. Checking the secure-element signature on-chain would need a plaintext reading or a separate
  attestation, so the check stays on the controller in this design.
