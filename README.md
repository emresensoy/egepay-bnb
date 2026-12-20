# StePay-BNB: Confidential Machine Payments

Industrial machines (CNC, EtherCAT-controlled equipment) are rented and billed per use. Putting usage and prices on a
public chain leaks a factory's production volume and negotiated prices. StePay-BNB keeps both encrypted with
[Zama FHEVM](https://docs.zama.org/protocol) on BNB Smart Chain testnet: the contract computes
`cost = price × usage` on encrypted values and settles in the confidential token cUSDCMock (ERC-7984).

Entry for the BNB Privacy Hackathon (HackQuest), Zama track "Confidential Onchain Finance".

> Work in progress. Architecture, confidentiality model, deployment and demo sections are added as milestones land.

## Repository layout

| Path         | Contents                                                                               |
| ------------ | -------------------------------------------------------------------------------------- |
| `contracts/` | Solidity contracts and tests (Hardhat 3, `@fhevm/hardhat-plugin-v3`)                   |
| `gateway/`   | Machine gateway simulator: encrypts usage and reports it ([README](gateway/README.md)) |
| `web/`       | Owner / renter / auditor web app, planned                                              |

## Requirements

- Node.js 22.23.4 or newer (`.nvmrc` pins 24), npm 10 or newer

## Setup and test

```bash
npm install
npm test          # compiles and runs the contract tests in FHEVM mock mode
npm run lint      # contracts and gateway
```

The local end-to-end run (Hardhat node, deploy, gateway CLI) is described in [gateway/README.md](gateway/README.md).

For BSC testnet, copy `.env.example` to `.env` and fill in the testnet keys. `.env` is git-ignored.

## Network

BNB Smart Chain testnet, chain ID 97. Zama protocol addresses come from the
[Zama protocol registry](https://github.com/zama-ai/protocol-registry); contracts read them through
`ZamaBscConfig` instead of hard-coding them.

## License

MIT. The `contracts/` scaffold is derived from
[zama-ai/fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (BSD-3-Clause-Clear).
