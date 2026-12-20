# EgePay-BNB: Confidential EV Charging Payments

EgePay-BNB lets drivers pay for EV charging on-chain without publishing how much anyone charged, what they paid,
or what the operator earns. It runs on BNB Smart Chain testnet. [Zama FHEVM](https://docs.zama.org/protocol)
bills encrypted energy at an encrypted tariff, and payments settle in the confidential token cUSDCMock (ERC-7984).

Entry for the BNB Privacy Hackathon (HackQuest), Zama track "Confidential Onchain Finance".

- **Live demo:** https://www.egerobotics.com/egepay/ (BNB Smart Chain testnet, any injected wallet such as MetaMask)
- **Contracts:** deployed and verified on BSC testnet ([addresses](#deployed-contracts))
- **Pitch video (2:47):** https://youtu.be/QCcsJo3I12s (script: [docs/pitch-video.md](docs/pitch-video.md))
- **Hackathon submission text:** [docs/submission.md](docs/submission.md)

## The problem

Fleets, taxi and delivery operators and car-sharing companies charge at shared charge points and pay per kWh.
Paying on a public chain would give them programmable settlement, escrow and auditability. It would also publish
their whole business:

- **Energy per session:** how much each fleet charges, where and when. That is its route and demand data.
- **Tariffs:** what each charge-point operator charges.
- **Revenue:** what each operator earns per site.
- **Balances:** how much each fleet holds in escrow.

Competitors could read all of it, so these payments stay in closed roaming platforms and monthly invoices.

## What EgePay does

- **Encrypted tariff:** the charge-point owner sets the tariff, encrypted in the browser.
- **Encrypted readings:** the charger's gateway reports each meter reading encrypted.
- **Encrypted billing:** at the end of a session, the contract computes `cost = tariff × energy` on ciphertexts.
  It pays the owner from the driver's encrypted escrow. If the escrow is short, it pays nothing and records the
  debt. An observer cannot tell which of the two happened.
- **Private reads:** each party decrypts only its own values. Decryption happens client-side, with an EIP-712
  signature, through Zama's relayer.
- **Selective disclosure:** an owner can appoint an auditor, for example an accountant, a landlord taking a revenue
  share, or a regulator. The owner can remove the auditor later.

The contracts work for any machine billed per unit of use. In the code, "machine" is a charge point, "renter" is a
driver or fleet, and the usage unit is Wh.

## Architecture

```mermaid
flowchart LR
    subgraph Off-chain
        O["Owner (browser)"]
        D["Driver / fleet (browser)"]
        A["Auditor (browser)"]
        G["Charge-point gateway (CLI)"]
        M["Energy meter"]
    end
    subgraph BSC["BNB Smart Chain testnet"]
        R["MachineRegistry: charge points, encrypted tariff, drivers, auditor"]
        U["UsageMeter: encrypted session and lifetime energy"]
        B["EgePayBilling: encrypted escrow, cost, debt, income"]
        T["cUSDCMock (ERC-7984)"]
    end
    Z["Zama relayer, coprocessors, KMS"]

    M -->|"Wh readings"| G
    O -->|"encrypted tariff"| R
    G -->|"encrypted Wh"| U
    D -->|"encrypted deposit, start / stop"| B
    B -->|"tariff handle"| R
    B -->|"close session"| U
    B -->|"confidential transfers"| T
    R & U & B -.->|"FHE operations"| Z
    O & D & A -.->|"signed user decryption"| Z
```

A charging session runs in these steps:

1. The owner registers a charge point with a gateway address and an encrypted tariff, in token base units per Wh.
   Then the owner approves drivers.
2. The driver wraps USDC into cUSDCMock and makes `EgePayBilling` an operator. Then the driver deposits an
   encrypted amount into escrow.
3. The driver starts a session. Billing snapshots the tariff handle and opens the meter.
4. The gateway encrypts each meter reading for `UsageMeter` and reports it. The meter adds the reading to the
   session total and the lifetime total. Each report is clamped to 2³²−1 Wh.
5. The driver or the owner stops the session. Billing closes the meter and computes `cost = energy × tariff`.
   - If the escrow covers the cost, the full cost moves to the owner.
   - If not, 0 moves and the cost is stored as encrypted debt.
6. When there is debt, the driver tops up escrow and calls `retrySettlement`.

| Path           | Contents                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `contracts/`   | `MachineRegistry`, `UsageMeter`, `EgePayBilling` and tests (Hardhat 3, `@fhevm/solidity` 0.14)  |
| `gateway/`     | Gateway CLI: encrypts energy readings and reports them ([README](gateway/README.md))            |
| `web/`         | Owner, driver and auditor app (Next.js, wagmi, `@zama-fhe/react-sdk`) ([README](web/README.md)) |
| `deployments/` | Deployed addresses per network                                                                  |
| `docs/`        | Pitch video script                                                                              |

## Confidentiality model

The contracts grant decryption access with `FHE.allow`. This table shows what is encrypted and who can decrypt it:

| Encrypted value                   | Owner | Driver   | Auditor | Gateway | Held by                       |
| --------------------------------- | ----- | -------- | ------- | ------- | ----------------------------- |
| Tariff (base units per Wh)        | yes   | approved | yes     | no      | `MachineRegistry`             |
| Energy of a session               | yes   | own      | yes     | no      | `UsageMeter`, `EgePayBilling` |
| Cost and unpaid debt of a session | yes   | own      | yes     | no      | `EgePayBilling`               |
| Lifetime energy of a charge point | yes   | no       | yes     | no      | `UsageMeter`                  |
| Income of a charge point          | yes   | no       | yes     | no      | `EgePayBilling`               |
| Escrow balance                    | no    | own      | no      | no      | `EgePayBilling`               |
| cUSD token balance                | own   | own      | own     | own     | cUSDCMock                     |

What stays public on-chain:

- The addresses of owners, gateways, approved drivers and auditors.
- Charge-point labels.
- Which driver charged where, and when each session started and stopped.
- How many readings a gateway sent.
- Deposit and withdrawal events, which carry no amounts.

How the model holds up:

- **Nobody else can decrypt.** Zama's coprocessors compute on the ciphertexts. To decrypt a value, a user needs an
  ACL grant and must sign an EIP-712 request, which the KMS threshold network answers. Validators, RPC providers,
  indexers and other drivers see only handles.
- **Short balances do not leak.** A deposit, withdrawal or settlement that the balance cannot cover moves 0 and
  does not revert. An observer cannot tell a short escrow from a paid session. Only the owner and the driver see the
  debt.
- **Grants are permanent per ciphertext.** Revoking a driver or removing an auditor blocks new values only. Each
  report and each settlement creates a new handle, so later totals are not shared with a removed party.
- **Auditors see forward, plus running totals.**
  - A new auditor gets the current tariff at once.
  - Lifetime energy and income are running totals. The first total computed after the appointment is shared with
    the auditor, and it includes earlier activity.
  - Energy and cost of sessions that closed before the appointment stay hidden.

## Try it

### Live demo (BSC testnet)

1. Open https://www.egerobotics.com/egepay/ and connect a wallet on BNB Smart Chain testnet (chain 97). Get gas from
   a tBNB faucet.
2. **Owner tab:** register a charge point with a label and a tariff such as 0.30 cUSD/kWh. The gateway field is
   prefilled with the EgePay demo gateway, a service on our server. On the charge point's card, approve a driver
   address. It can be your own address.
3. **Driver tab:** click "Mint and wrap 100 test USDC", deposit to escrow, then click "Start charging".
4. Wait. The demo gateway picks up the session and reports an encrypted reading every 20 seconds. Each reading is
   a simulated 11 kW charge, sped up 30×, so about 1.8 kWh per reading. It stops reporting after 10 minutes.
   "Energy" in the session row grows live.
5. **Driver tab:** click "Stop and pay". Then click "Unlock my encrypted values", which is a free signature, to
   see energy, cost, debt and escrow.
6. **Owner tab:** appoint an auditor. Then open the **Auditor tab** with the auditor's wallet.

The panel on the right of every tab shows what is encrypted and who can decrypt it, with your role highlighted.

To use your own gateway instead, register its address and report with the CLI. Put the gateway's private key in
`.env` as `GATEWAY_PRIVATE_KEY`, then run
`npm run gateway -w gateway -- run <chargePointId> --power 11 --speed 60 --network bscTestnet`.

### Local, from source

Requires Node.js 22.23.4 or newer (`.nvmrc` pins 24) and npm 10 or newer.

```bash
npm install
npm test          # contract tests in FHEVM mock mode
npm run lint      # contracts, gateway and web

npm run chain -w contracts             # terminal 1: Hardhat node with the cleartext FHEVM stack
npm run deploy:localhost -w contracts  # terminal 2
npm run e2e:local -w gateway           # owner, driver and gateway CLI through a full session
npm run e2e -w web                     # the same flow through the web app in Playwright
npm run dev -w web                     # http://localhost:3000
```

### BSC testnet, from source

Copy `.env.example` to `.env` and fill in testnet-only keys. Git ignores `.env`.

```bash
npm run deploy:bscTestnet -w contracts    # writes deployments/bsc-testnet.json
npm run verify:bscTestnet -w contracts -- <address> <constructor args...>
npm run e2e:testnet -w gateway            # register, wrap, deposit, report, settle, decrypt per role
web/deploy/publish.sh                     # static build of the web app, served by nginx
```

## Deployed contracts

The network is BNB Smart Chain testnet, chain ID 97. The contracts get Zama's protocol addresses from
`ZamaBscConfig` in `@fhevm/solidity`; the source list is the
[protocol registry](https://github.com/zama-ai/protocol-registry). The deployed addresses are also in
[`deployments/bsc-testnet.json`](deployments/bsc-testnet.json).

| Contract         | Address                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| MachineRegistry  | [`0x3ee7976f2676e0ea0a5a69d4f589522039b361c2`](https://testnet.bscscan.com/address/0x3ee7976f2676e0ea0a5a69d4f589522039b361c2#code) |
| UsageMeter       | [`0xaa84dfce68900d913e4822d070e3d448723e20f9`](https://testnet.bscscan.com/address/0xaa84dfce68900d913e4822d070e3d448723e20f9#code) |
| EgePayBilling    | [`0xb3ae11ef9991c8d8c53c3c56c26662a8889371f6`](https://testnet.bscscan.com/address/0xb3ae11ef9991c8d8c53c3c56c26662a8889371f6#code) |
| cUSDCMock (Zama) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)      |

Gas measured on BSC testnet on 2026-12-20 by `npm run e2e:testnet`:

| Step                                  | Gas       |
| ------------------------------------- | --------- |
| `registerMachine` (encrypted tariff)  | 517,786   |
| `approveRenter`                       | 148,531   |
| `deposit` (encrypted amount)          | 641,856   |
| `startSession`                        | 186,299   |
| `reportUsage` (one encrypted reading) | 597,008   |
| `stopSession` (multiply and settle)   | 1,106,860 |

Timings from the same run:

- At the testnet gas price of 0.1 gwei, a whole session costs well under 0.001 tBNB.
- Encrypting one value in the client takes about 6 s through the relayer.
- Each transaction confirms in about 5 s.
- Decrypting one value takes about 2 s once the user has signed the permit.

## Limitations

- **The gateway is trusted for the readings.** It encrypts what the meter reports, so it knows each reading and
  could add them up itself. It never gets access to totals, costs or money. The privacy goal is to hide data from
  the public and from other market participants, not from the charge point's own metering. The chain cannot detect
  a false reading.
- **One tariff per charge point.** Every approved driver sees the same price. Per-fleet negotiated tariffs would
  need a price per charge point and driver.
- **No pre-authorization.** A driver can start a session with too little escrow. The owner sees the debt only after
  the session, and must collect it off-chain.
- **All-or-nothing settlement.** A short escrow pays 0 and records the full cost as debt. There are no partial
  payments.
- **Session metadata is public.** Start and stop times show how long a session lasted. The report count shows how
  often the gateway reported, but not how much energy flowed: in `run` mode the CLI reports at a fixed interval,
  and sends an encrypted 0 when no energy flowed.
- **Test token.** Billing uses Zama's cUSDCMock. Anyone can mint its underlying USDCMock.
- **SDK version.** `@zama-fhe/sdk` 3.9.2 pins `@fhevm/sdk` 0.13.9 while the protocol is v0.14. The two worked
  together on BSC testnet in the run above.
- **SDK shutdown bug.** With the Node relayer transport, the SDK keeps threads alive after `sdk.terminate()`, so
  the CLI exits explicitly.
- **No audit.** The contracts have not been audited.

## Path to mainnet

1. **Network and token.** Deploy on BNB Smart Chain mainnet once the Zama protocol registry lists it. Settle in a
   confidential ERC-7984 wrapper of a real stablecoin instead of cUSDCMock. The billing contract takes the token
   address in its constructor, so this needs no code change.
2. **Relayer access.** Confirm Zama's mainnet relayer terms, such as an API key and rate limits. If a key is
   required, call the relayer through a small backend proxy so that browsers never get the key.
3. **Trusted metering.** Sign readings in the meter's secure element and check the signatures in the gateway.
   The [gateway README](gateway/README.md#hardware-path-energy-meter-esp32-charge-point-controller) describes this
   hardware path. Existing chargers can bridge their OCPP `MeterValues`. Gateway keys rotate with `setGateway`.
4. **Commercial features.**
   - Per-fleet tariffs.
   - An encrypted pre-authorization hold at session start, so a session cannot run past the escrow.
   - Partial payments and platform fees.
   - A dispute window before income is released.
5. **Operations.**
   - An external audit and a multisig deployer.
   - An HCU (FHE compute) budget per transaction. `stopSession` is the heaviest: one multiplication, a comparison,
     a select, subtractions and a confidential transfer.
   - An event indexer for the web app instead of polling.

## License

MIT. The `contracts/` scaffold is derived from
[zama-ai/fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (BSD-3-Clause-Clear).
