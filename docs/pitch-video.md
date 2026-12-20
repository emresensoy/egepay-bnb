# StePay-BNB pitch video: script and shot list

Target length: 3:00. The narration below is about 330 words: about 2:20 at 145 words per minute, which leaves room for
pauses on the key shots. Everything shown runs
on BNB Smart Chain testnet against the deployed contracts. Nothing is mocked.

## Before recording

1. **Browser profiles.** Prepare three browser profiles with MetaMask on BSC testnet, each funded with tBNB:
   - **Owner:** "Depot Izmir" (a fresh charge point is registered on camera).
   - **Driver:** "Fleet A" (already holding wrapped cUSD).
   - **Auditor.**
2. **Gateway terminal.** Open a terminal in `gateway/` with a large font. `.env` must hold the key of the gateway
   address you will register.
3. **Explorer tab.** Open a BscScan testnet tab on `StePayBilling`:
   `0xbeee3c8d1a39b499f327fe19afe2e0530eb5821b`.
4. **Wait times.** Encryption takes about 6 s through the relayer, and transactions about 5 s. Record in real time
   and cut the waits in the edit: keep the first wait with a "encrypting in your browser…" caption, and speed up
   the rest by 4×.
5. **Window.** Set the window to 1920×1080 and browser zoom to 125 %. Hide the bookmarks bar and extensions, except
   MetaMask.

## Script

| Time      | Shot (picture)                                                                                                                                                                                                      | Narration (voice-over)                                                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | `media/opening.mp4` (built by `docs/video/make-opening.sh` from Pexels stock): plug going in, connector close-up, car charging; title **StePay · Confidential EV charging payments on BNB Chain** fades in at 0:10. | "Every day, delivery fleets plug into shared charge points. Each session is a payment, and each payment is business data."                                                                                                                                                                  |
| 0:15–0:35 | Animated BscScan-style table, mocked as a graphic: rows "Fleet A · Depot 3 · 42.7 kWh · €12.81", "Fleet B · Depot 3 · 18.2 kWh · €4.55", with a red highlight.                                                      | "Put those payments on a public chain and you publish it all: how much each fleet charges, where, at what tariff, and what every operator earns. Competitors can read your routes and your prices. So this market still runs on closed platforms and monthly invoices."                     |
| 0:35–0:55 | Architecture diagram from the README (Mermaid export). Highlight in sequence: Owner, then Gateway, then StePayBilling, then cUSDCMock.                                                                              | "StePay keeps the numbers encrypted end to end with Zama's FHEVM on BNB Smart Chain. The tariff is encrypted, every meter reading is encrypted, and the contract computes cost equals tariff times energy on ciphertexts. Then it settles in a confidential ERC-7984 token."                |
| 0:55–1:15 | **Owner profile.** Owner tab: type "Depot Izmir", the gateway address and 0.30 cUSD/kWh. Click "Encrypt tariff and register", then approve the driver. Zoom on the confidentiality panel.                           | "The charge-point owner registers a charger. The tariff is encrypted in the browser before it leaves the page. Then the owner approves a fleet. The panel on the right always shows what is encrypted and who can decrypt it."                                                              |
| 1:15–1:35 | **Driver profile.** Driver tab: deposit 10, click "Encrypt and deposit", then "Start charging" on Depot Izmir.                                                                                                      | "The fleet deposits into escrow. The amount is encrypted too. Then the driver starts charging."                                                                                                                                                                                             |
| 1:35–1:55 | **Terminal.** `npm run gateway -w gateway -- run <id> --power 11 --speed 60 --reports 3 --network bscTestnet`. Show the three "report sent" lines.                                                                  | "At the charger, our gateway reads the energy meter and reports every reading encrypted. In production, a signing module sits next to the meter. The gateway can write readings, but it can never read a total or a payment."                                                               |
| 1:55–2:10 | **BscScan.** Open the `reportUsage` and `stopSession` transactions: input data is handles, and logs carry no amounts.                                                                                               | "On the explorer, anyone can see that a session happened, but not a single number: no kWh, no price, no amount."                                                                                                                                                                            |
| 2:10–2:30 | **Driver profile.** Click "Stop and pay", then "Unlock my encrypted values" (MetaMask signature). Energy, cost and escrow appear.                                                                                   | "When the driver stops, the contract multiplies encrypted energy by the encrypted tariff and pays the owner from escrow. If the escrow is short, it pays nothing and records the debt, and outsiders can't tell the difference. One free signature, and the driver sees their own numbers." |
| 2:30–2:45 | **Owner profile:** Income and Lifetime energy decrypted. **Auditor profile:** tariff visible, an earlier session shows "not shared with you".                                                                       | "The owner sees income per charger. An auditor appointed by the owner sees the tariff and the totals from then on. Sessions that closed before stay hidden."                                                                                                                                |
| 2:45–3:00 | Closing card: live demo URL `egerobotics.com/stepay`, GitHub repo, verified contract addresses, logos of BNB Chain and Zama (only if the hackathon allows logo use).                                                | "StePay is live on BSC testnet with verified contracts. Next comes signed metering, per-fleet tariffs and a real confidential stablecoin on mainnet. Charging payments that settle on-chain and stay private. Thanks for watching."                                                         |

## Notes for the edit

- **Opening shot.** `docs/video/make-opening.sh` downloads the stock clips and renders `media/opening.mp4`
  (1920×1080, 15 s, no audio). `media/` is git-ignored. The clips are under the
  [Pexels license](https://www.pexels.com/license/): free to use and edit, no attribution required, but no
  endorsement by the people or brands shown may be implied. They are listed in the script and under "Credits"
  below.

- **Captions.** Burn in short captions for the key facts: "encrypted in your browser", "FHE: tariff × energy on
  ciphertexts", "only handles on-chain", "decrypted with your signature only".
- **0:15–0:35 graphic.** The red table shows what a public chain would expose. Label it on screen as an
  illustration, so viewers do not take it for StePay data.
- **Facts not to overstate in narration.**
  - The gateway knows each individual reading. Only totals and money are hidden from it.
  - Settlement is all-or-nothing.
  - The token is a test token.
    The README lists these under "Limitations".
- **Music.** "Inspired" by Kevin MacLeod, used under CC BY 4.0. `make-opening.sh` also writes
  `media/music-bed.m4a`, a 3:00 bed at about −28 LUFS with fades, to lay under the narration (voice around
  −16 LUFS). The opening shot carries the same track at −18 LUFS. Duck it under the voice where the narration
  starts.
- **Export.** 1080p, MP4 (H.264). Upload where the HackQuest submission form accepts it (YouTube unlisted or similar).
  Publishing the video needs the owner's go-ahead.

## Credits

Music: "Inspired" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0 License,
http://creativecommons.org/licenses/by/4.0/. Put this line in the video description or the end card.

Stock footage from [Pexels](https://www.pexels.com/license/): videos
[9790139](https://www.pexels.com/video/9790139/), [9790138](https://www.pexels.com/video/9790138/) and
[9790134](https://www.pexels.com/video/9790134/).
