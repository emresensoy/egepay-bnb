# StePay-BNB: Confidential Machine Payments

EV fleets charge at shared charge points and pay per kWh. On a public chain, per-session energy and negotiated
tariffs leak which fleet charges where and how much, and what each operator charges each customer. StePay-BNB keeps
both encrypted with [Zama FHEVM](https://docs.zama.org/protocol) on BNB Smart Chain testnet. The contract computes
`cost = tariff × energy` on encrypted values and settles in the confidential token cUSDCMock (ERC-7984).

The contracts work for any machine billed per unit of use. In this repository, the "machine" is a charge point, the
"renter" is a driver or fleet, and the usage unit is Wh.

Entry for the BNB Privacy Hackathon (HackQuest), Zama track "Confidential Onchain Finance".

> Work in progress. Architecture, confidentiality model, deployment and demo sections are added as milestones land.

**Live demo:** https://www.egerobotics.com/stepay/ (BNB Smart Chain testnet; any injected wallet such as MetaMask)

## Repository layout

| Path         | Contents                                                                               |
| ------------ | -------------------------------------------------------------------------------------- |
| `contracts/` | Solidity contracts and tests (Hardhat 3, `@fhevm/hardhat-plugin-v3`)                   |
| `gateway/`   | Machine gateway simulator: encrypts usage and reports it ([README](gateway/README.md)) |
| `web/`       | Owner, driver and auditor web app ([README](web/README.md))                            |

## Requirements

- Node.js 22.23.4 or newer (`.nvmrc` pins 24), npm 10 or newer

## Setup and test

```bash
npm install
npm test          # compiles and runs the contract tests in FHEVM mock mode
npm run lint      # contracts, gateway and web
```

The local end-to-end run (Hardhat node, deploy, gateway CLI) is described in [gateway/README.md](gateway/README.md).

For BSC testnet, copy `.env.example` to `.env` and fill in the testnet keys. `.env` is git-ignored.

## Network

BNB Smart Chain testnet, chain ID 97. Zama protocol addresses come from the
[Zama protocol registry](https://github.com/zama-ai/protocol-registry); contracts read them through
`ZamaBscConfig` instead of hard-coding them.

Deployed and verified (addresses also in [`deployments/bsc-testnet.json`](deployments/bsc-testnet.json)):

| Contract         | Address                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| MachineRegistry  | [`0x6e7494d418404336bc0683859d99d06ba2172518`](https://testnet.bscscan.com/address/0x6e7494d418404336bc0683859d99d06ba2172518#code) |
| UsageMeter       | [`0x5703834d605496099108a44b069891db305a2fb9`](https://testnet.bscscan.com/address/0x5703834d605496099108a44b069891db305a2fb9#code) |
| StePayBilling    | [`0xbeee3c8d1a39b499f327fe19afe2e0530eb5821b`](https://testnet.bscscan.com/address/0xbeee3c8d1a39b499f327fe19afe2e0530eb5821b#code) |
| cUSDCMock (Zama) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)      |

`npm run e2e:testnet -w gateway` runs the whole flow against these contracts ([gateway README](gateway/README.md)).

## License

MIT. The `contracts/` scaffold is derived from
[zama-ai/fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (BSD-3-Clause-Clear).
