# StePay gateway simulator

The gateway is the machine-side component. It measures usage and encrypts each reading for the `UsageMeter`
contract. It then reports the encrypted handle and its input proof from its own key. Plaintext usage never leaves
the process. The gateway also cannot read usage back: the meter grants the session total only to the machine owner,
the renter and the auditor.

## Commands

Run from the repository root. Node 22.23.4 or newer runs the TypeScript sources directly, with no build step.

```bash
npm run gateway -w gateway -- info                     # gateway address, gas balance, contract addresses
npm run gateway -w gateway -- status 1                 # public state of machine 1
npm run gateway -w gateway -- report 1 42              # encrypt and report 42 units
npm run gateway -w gateway -- run 1 --interval 30      # report every 30 s from the machine simulator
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
still sends an encrypted 0, so the timing of transactions does not show when the machine works. When no session is
open, readings are dropped and logged, because there is no one to bill.

When a report fails before it reaches the chain, its units are carried into the next interval. When a report was
broadcast but its receipt could not be read, its units are not resent, because double billing is worse than a gap.
Each report and each session total are clamped to 2^32 − 1 units, as in the contract.

### Sources

- `sim` (default): a CNC-like machine that alternates between running and idle. `--duty` is the share of time it
  runs, and `--rate` is the units per running second. `--seed` makes a run repeatable.
- `stdin`: one non-negative integer per line, added to the next report. Blank lines and `#` comments are skipped.
  Any other line stops the run, because a gateway must not guess at malformed readings. This is the input for a
  real device bridge.

## Local end-to-end run

```bash
npm run chain -w contracts            # terminal 1: Hardhat node with the cleartext FHEVM stack
npm run deploy:localhost -w contracts # terminal 2: writes deployments/localhost.json
npm run e2e:local -w gateway
```

The script registers a machine with an encrypted price, funds the renter's escrow and starts a session. It then
drives this CLI with `report`, `run --source stdin` and `run`, and stops the session. It checks four things:

- `cost = usage × price`.
- The escrow went down by the cost.
- The owner's income went up by the cost.
- The gateway is refused (`NotEntitledError`) when it tries to decrypt usage or cost.

The SDK's `hardhat` chain preset still carries the gateway chain ID and verifying contracts of the older local stack.
`src/network.ts` overrides them with the values of `@fhevm/host-contracts-cleartext` 0.14.2, the stack that
`hardhat node` deploys.

## Hardware path: ESP32 and CAM232

The simulator stands in for this chain, which is not built in this repository:

```text
machine (spindle, axis or EtherCAT IO signals)
  → ESP32: counts usage (spindle-on time, pulses, cycles) and signs each reading with a secure element
  → CAM232 (embedded Linux CNC terminal on the shop-floor network): checks the signature, then runs this gateway
  → encrypted reading + input proof → UsageMeter on BNB Smart Chain
```

Each device does a different part of the work:

- **The ESP32 counts and signs, but does not encrypt.** FHE input encryption needs the network's public key (tens
  of MB) and a zero-knowledge proof of the ciphertext. Both are far beyond an MCU. A secure element (for example
  ATECC608) holds the device key, so a reading can be traced to the device that produced it.
- **CAM232 encrypts and submits.** It already sits next to the machine for DNC, so it can host the gateway process
  and its key. It feeds verified readings into `run --source stdin`, or the Rust client of the Zama SDK takes over
  this role (that client talks to a local SDK daemon). The CPU architecture of the CAM232 board decides between
  Node and the Rust client; this is still to be confirmed.
- **The contract still trusts the gateway key, not the ESP32.** `reportUsage` accepts only the gateway registered
  for the machine. Checking the secure-element signature on-chain would need a plaintext reading or a separate
  attestation, so it stays on the CAM232 in this design.
