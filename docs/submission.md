# HackQuest submission

Draft text for the BNB Privacy Hackathon submission form. Each section maps to a usual HackQuest field: copy it into
the matching field. Before submitting, check the field names and length limits on the actual form, and fill in the
items marked `TODO`.

## Project name

StePay-BNB

## Track

Zama: Confidential Onchain Finance

## One-liner

Confidential EV charging payments on BNB Chain: encrypted tariffs, encrypted metering and encrypted settlement with
Zama FHE.

## Links

| Item                | Link                                                                                |
| ------------------- | ----------------------------------------------------------------------------------- |
| Live demo (app)     | https://www.egerobotics.com/stepay/                                                 |
| Code                | https://github.com/emresensoy/stepay-bnb                                            |
| Video pitch         | `TODO: video link`                                                                  |
| Social introduction | `TODO: X post link`                                                                 |
| StePayBilling       | https://testnet.bscscan.com/address/0xbeee3c8d1a39b499f327fe19afe2e0530eb5821b#code |
| UsageMeter          | https://testnet.bscscan.com/address/0x5703834d605496099108a44b069891db305a2fb9#code |
| MachineRegistry     | https://testnet.bscscan.com/address/0x6e7494d418404336bc0683859d99d06ba2172518#code |

## Description

### Problem

Fleets, taxi and delivery operators and car-sharing companies charge at shared charge points and pay per kWh.
Settling those payments on a public chain would bring programmable escrow, instant settlement and auditability. It
would also publish the business:

- how much energy each fleet charged, where and when, which is its route and demand data;
- the tariff each operator charges;
- what each operator earns per site;
- what each fleet keeps in escrow.

Competitors could read all of it, so this market stays on closed roaming platforms and monthly invoices.

### Solution

StePay keeps every amount encrypted end to end on BNB Smart Chain, using Zama FHEVM.

1. The charge-point owner sets the tariff, encrypted in the browser.
2. The charger's gateway encrypts each meter reading (Wh) and reports it on-chain.
3. When the session stops, `StePayBilling` computes `cost = energy × tariff` on ciphertexts.
4. The contract pays the owner from the driver's encrypted escrow in cUSDCMock, a confidential ERC-7984 token.
   - If the escrow is short, it pays 0 and records the debt. It does not revert, so nobody outside can tell a short
     balance from a paid session.
   - The driver tops up escrow and retries the payment.
5. Each party decrypts only its own values, with one EIP-712 signature, through Zama's relayer.

Anyone can see that a session happened, but never a number: no kWh, no price, no amount.

### Confidentiality design

| Encrypted value                    | Owner | Driver   | Auditor | Gateway |
| ---------------------------------- | ----- | -------- | ------- | ------- |
| Tariff                             | yes   | approved | yes     | no      |
| Energy, cost and debt of a session | yes   | own      | yes     | no      |
| Lifetime energy and income         | yes   | no       | yes     | no      |
| Escrow balance                     | no    | own      | no      | no      |

- **Access control.** Every grant is an explicit `FHE.allow` in the contracts. The gateway can write readings but
  can never read a total, a cost or a balance.
- **Selective disclosure.** An owner can appoint an auditor, such as an accountant, a landlord on revenue share, or
  a regulator. The auditor sees the tariff and the totals from then on. Earlier sessions stay hidden. Removing the
  auditor stops access to new values.
- **No balance leaks.** Short balances never revert. Deposit, withdrawal and settlement move 0 instead.
- **Steady report rhythm.** The gateway reports at a fixed rhythm and sends encrypted zeros when no energy flows, so
  transaction timing does not reveal the charging curve.
- **Public on purpose.** These stay public: participants' addresses, charge-point labels, session start and stop
  times, and the number of readings.

### UX with encrypted state

The web app has three views: owner, driver and auditor.

- **Locked values.** Encrypted values show as 🔒 until the user signs one free decryption permit. They then
  decrypt in the browser. A value the contract never shared with this user reads "not shared with you", not an
  error.
- **Confidentiality panel.** Every screen has a panel that shows what is encrypted and who can decrypt it, with the
  current role highlighted.
- **Visible progress.** Encryption and confirmation steps show their progress. Energy grows live while a car
  charges. "Retry payment" appears only when the decrypted debt is above zero.

### End to end on BSC testnet

- **Deployment.** Three contracts are deployed and verified on BscScan and Sourcify.
- **Demo gateway.** It runs on our server. Any charge point registered with its address gets a simulated 11 kW
  charge, reported encrypted every 20 seconds. Judges can run the whole flow from the browser, with no CLI:
  1. Register a charge point and approve yourself as a driver.
  2. Mint and wrap test USDC, deposit, start charging.
  3. Watch the energy rise, then stop and pay.
  4. Decrypt the energy, cost and debt.
  5. Appoint an auditor.
- **Testnet test run.** `npm run e2e:testnet` runs the same flow with four separate keys: owner, driver, gateway and
  auditor. It checks that each party decrypts exactly what it was granted and that the gateway is refused. Sample
  transactions from that run:
  - encrypted tariff registration:
    [`0x5cdf…cd95`](https://testnet.bscscan.com/tx/0x5cdf5c49291f5ea5d04db843efc9f558c5278d040b7c27741e1ae7be056bcd95)
  - encrypted deposit:
    [`0x7405…bb6e`](https://testnet.bscscan.com/tx/0x7405dda706e6b955f2c064dc346447c08a8a5df0ca29b57547f17afa4d70bb6e)
  - encrypted meter report:
    [`0xbc4e…dda2`](https://testnet.bscscan.com/tx/0xbc4eb3303c3e8f4fe5ab62ca43276eefeaa7ddf4d509ad031c7453778bb1dda2)
  - FHE settlement:
    [`0x87ad…89b6`](https://testnet.bscscan.com/tx/0x87adfac8f2a2783b78d61426d1d81fa6d1d2f909bd86eea2665be19cd67889b6)
- **Measured performance.** Encryption takes about 6 s through the relayer, and each transaction about 5 s.
  `stopSession` (FHE multiply and settle) uses 1.1M gas; a whole session costs well under 0.001 tBNB.

### Mainnet readiness

- **Token.** The token address is a constructor argument. Moving to a confidential wrapper of a real stablecoin
  needs no code change.
- **Limitations.** They are documented honestly in the README:
  - The gateway knows the individual readings it encrypts.
  - Each charge point has one tariff.
  - There is no pre-authorization hold.
  - Settlement is all-or-nothing.
- **Mainnet path.** Every limitation has a concrete next step:
  - Meter readings signed in a secure element, with an OCPP `MeterValues` bridge for existing chargers.
  - Per-fleet tariffs.
  - An encrypted pre-authorization hold.
  - A relayer proxy for mainnet API keys.
  - An external audit, a multisig deployer and an HCU budget per transaction.
- **Hardware.** The metering hardware is our own field: energy meter (S0 or Modbus), then an ESP32 with a secure
  element, then the charge-point controller that runs the gateway.

## Progress during the hackathon

Everything was built during the hackathon (first commit 2026-12-20):

- **Contracts:** `MachineRegistry`, `UsageMeter` and `StePayBilling` on `@fhevm/solidity` 0.14, with unit tests in
  FHEVM mock mode.
- **Gateway:**
  - A gateway CLI that encrypts meter readings, from a simulated EV charge or stdin.
  - The demo gateway service.
- **Web app:** owner, driver and auditor views, built with Next.js, wagmi and `@zama-fhe/react-sdk`.
- **Tests:**
  - End-to-end runs on a local FHEVM node (CLI and Playwright UI).
  - An end-to-end run on BSC testnet.
- **Deployment:** contracts on BSC testnet, verified; the live demo.
- **Feedback for Zama:** two SDK findings, now documented.
  - The SDK's `hardhat` preset carries stale gateway values for the v0.14 local stack.
  - The Node relayer transport keeps threads alive after `sdk.terminate()`.

## Tech stack

- **Contracts:** Solidity 0.8.27, `@fhevm/solidity` 0.14, `@openzeppelin/confidential-contracts` 0.5.3 (ERC-7984), Hardhat 3
  with `@fhevm/hardhat-plugin-v3`.
- **Client:** `@zama-fhe/sdk` and `@zama-fhe/react-sdk` 3.9.2, viem, wagmi 3, Next.js 16, React 19, TypeScript.
- **Tests:** Hardhat (FHEVM mock), Node end-to-end scripts, Playwright.
- **Network:** BNB Smart Chain testnet, Zama relayer, cUSDCMock.
- **Hosting:** static export on nginx; the demo gateway as a systemd service.

## Team

Emre Şensoy, founder of EGEROBOTICS (İzmir, Türkiye). He is an embedded systems and electronics engineer, with
15+ years of building industrial hardware end to end: PCB, firmware and series production. That includes motor
drives, EtherCAT I/O and networked machine terminals. StePay comes from that work: machines and chargers produce the
usage data, and the payment rail should not leak it.

`TODO: add contact (X, Telegram or email) if the form asks for one.`

## Fundraising status

`TODO: for example "Not raised; bootstrapped."`
