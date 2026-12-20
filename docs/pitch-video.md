# EgePay-BNB pitch video: script and shot list

Target length: 3:00. The narration below is about 330 words: about 2:20 at 145 words per minute, which leaves room for
pauses on the key shots. Everything shown runs
on BNB Smart Chain testnet against the deployed contracts. Nothing is mocked.

## Recordings

`web/scripts/record-pitch.mjs` records the app shots on the live demo with real BSC testnet transactions. Each take
uses fresh owner, driver and auditor accounts, and the deployer sends them gas, so every screen shows one charge
point and one session.

```bash
PLAYWRIGHT_CHROMIUM_PATH=<chromium> node web/scripts/record-pitch.mjs   # about 6 minutes
```

Output goes to `media/recordings/` (git-ignored). All files are 1920×1080, H.264, with no audio:

| File                                     | Used at   | Content                                                                     |
| ---------------------------------------- | --------- | --------------------------------------------------------------------------- |
| `architecture.png`                       | 0:35–0:55 | Simplified architecture diagram for the video                               |
| `shots/0-55_owner-register.mp4`          | 0:55–1:15 | Label typed, demo gateway hint, tariff typed, "Encrypt tariff and register" |
| `shots/0-55_owner-approve.mp4`           | 0:55–1:15 | Driver address typed, "Approve"                                             |
| `shots/0-55_owner-panel.mp4`             | 0:55–1:15 | Cursor over the confidentiality panel                                       |
| `shots/1-15_driver-unlock.mp4`           | 1:15–1:35 | "Unlock my encrypted values"                                                |
| `shots/1-15_driver-faucet.mp4`           | 1:15–1:35 | "Mint and wrap 100 test USDC" (optional)                                    |
| `shots/1-15_driver-deposit.mp4`          | 1:15–1:35 | Encrypted deposit of 10 cUSD; escrow updates                                |
| `shots/1-15_driver-start.mp4`            | 1:15–1:35 | "Start charging"                                                            |
| `gateway-terminal.mp4`                   | 1:35–1:55 | Demo gateway log of that session: each reading shown as "→ encrypted"       |
| `shots/1-35_driver-charging.mp4`         | 1:35–1:55 | Energy rising live in the driver's view (about 90 s: speed it up)           |
| `shots/2-10_driver-stop-and-pay.mp4`     | 2:10–2:30 | "Stop and pay"; cost and unpaid decrypt; escrow drops                       |
| `shots/2-30_owner-income.mp4`            | 2:30–2:45 | Owner's income and lifetime energy decrypted                                |
| `shots/2-30_owner-auditor.mp4`           | 2:30–2:45 | Auditor address typed, "Set auditor"                                        |
| `shots/2-30_auditor-view.mp4`            | 2:30–2:45 | Auditor sees the tariff; lifetime, income and the session: "not shared"     |
| `owner.mp4`, `driver.mp4`, `auditor.mp4` | –         | Whole takes, if a cut needs more handle; cut points are in `cues.md`        |

Record these yourself:

- **BscScan, 1:55–2:10.** BscScan blocks headless browsers. Open
  https://testnet.bscscan.com/address/0xb3ae11ef9991c8d8c53c3c56c26662a8889371f6 and the UsageMeter address, then
  open a recent `stopSession` and `reportUsage` transaction. Show that the input is handles and proofs, and that
  the logs carry no amounts.
- **MetaMask (optional).** The automated takes use an injected wallet, so no MetaMask pop-ups appear. For one
  close-up of the free decryption signature, record "Unlock my encrypted values" with MetaMask on BSC testnet.

Editing notes:

- The app fills about two thirds of the frame width. Crop to 1536×864 around the content and scale to 1080p for a
  125 % look.
- Waits for encryption (about 4–6 s) and confirmations (about 5 s) are real time. Keep the first one with a caption
  such as "encrypting in your browser…". Speed the rest up 4×.

## Finished video

`web/scripts/build-pitch.mjs` builds the whole 2:47 video from the recordings, the opening shot and the music:

```bash
python3 -m venv .venv && .venv/bin/pip install piper-tts      # once
# once: put en_US-ljspeech-high.onnx and .onnx.json from huggingface.co/rhasspy/piper-voices in media/tts/
PLAYWRIGHT_CHROMIUM_PATH=<chromium> node web/scripts/build-pitch.mjs
```

- **Narration.** A synthetic voice (Piper, LJ Speech voice; the dataset is public domain) reads
  `docs/video/narration.txt`. That file has the script below, spelled out for the voice. Delete `media/tts/*.wav`
  after you change the text.
- **Scenes.** The public-ledger illustration (labelled as made-up data), the architecture diagram with highlights,
  "What the chain sees" (two real testnet transactions, decoded from RPC) and the closing card with credits are
  HTML scenes, rendered frame by frame.
- **App footage.** The app segments come from the recordings with speed ramps, a "fast-forward" tag and captions.
- **Audio.** The music ducks under the voice. The mix is normalised to −14 LUFS for YouTube and X.

Output: `media/egepay-pitch.mp4` (1080p30, H.264 + AAC) and `media/egepay-pitch.srt`.

## Demo video

`web/scripts/build-demo.mjs` builds a separate 2:27 product demo from the same recordings: the whole flow, step by
step, with captions, a quieter music bed and its own narration in `docs/video/narration-demo.txt`. Both builds share
`web/scripts/video-lib.mjs`. Output: `media/egepay-demo.mp4` and `media/egepay-demo.srt`.

## Script

| Time      | Shot (picture)                                                                                                                                                                                                      | Narration (voice-over)                                                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | `media/opening.mp4` (built by `docs/video/make-opening.sh` from Pexels stock): plug going in, connector close-up, car charging; title **EgePay · Confidential EV charging payments on BNB Chain** fades in at 0:10. | "Every day, delivery fleets plug into shared charge points. Each session is a payment, and each payment is business data."                                                                                                                                                                  |
| 0:15–0:35 | Animated BscScan-style table, mocked as a graphic: rows "Fleet A · Depot 3 · 42.7 kWh · €12.81", "Fleet B · Depot 3 · 18.2 kWh · €4.55", with a red highlight.                                                      | "Put those payments on a public chain and you publish it all: how much each fleet charges, where, at what tariff, and what every operator earns. Competitors can read your routes and your prices. So this market still runs on closed platforms and monthly invoices."                     |
| 0:35–0:55 | `architecture.png`. Highlight in sequence: owner, then gateway, then EgePayBilling, then cUSDCMock.                                                                                                                 | "EgePay keeps the numbers encrypted end to end with Zama's FHEVM on BNB Smart Chain. The tariff is encrypted, every meter reading is encrypted, and the contract computes cost equals tariff times energy on ciphertexts. Then it settles in a confidential ERC-7984 token."                |
| 0:55–1:15 | `0-55_owner-register`, `0-55_owner-approve`, `0-55_owner-panel`. Zoom on the confidentiality panel.                                                                                                                 | "The charge-point owner registers a charger. The tariff is encrypted in the browser before it leaves the page. Then the owner approves a fleet. The panel on the right always shows what is encrypted and who can decrypt it."                                                              |
| 1:15–1:35 | `1-15_driver-deposit`, `1-15_driver-start` (optionally `1-15_driver-faucet` first).                                                                                                                                 | "The fleet deposits into escrow. The amount is encrypted too. Then the driver starts charging."                                                                                                                                                                                             |
| 1:35–1:55 | `gateway-terminal.mp4`, then `1-35_driver-charging` (sped up) as energy rises.                                                                                                                                      | "At the charger, our gateway reads the energy meter and reports every reading encrypted. In production, a signing module sits next to the meter. The gateway can write readings, but it can never read a total or a payment."                                                               |
| 1:55–2:10 | **BscScan.** Open the `reportUsage` and `stopSession` transactions: input data is handles, and logs carry no amounts.                                                                                               | "On the explorer, anyone can see that a session happened, but not a single number: no kWh, no price, no amount."                                                                                                                                                                            |
| 2:10–2:30 | `1-15_driver-unlock` (or your MetaMask close-up), then `2-10_driver-stop-and-pay`: cost and escrow decrypt.                                                                                                         | "When the driver stops, the contract multiplies encrypted energy by the encrypted tariff and pays the owner from escrow. If the escrow is short, it pays nothing and records the debt, and outsiders can't tell the difference. One free signature, and the driver sees their own numbers." |
| 2:30–2:45 | `2-30_owner-income`, `2-30_owner-auditor`, `2-30_auditor-view`: tariff visible, the earlier session "not shared with you".                                                                                          | "The owner sees income per charger. An auditor appointed by the owner sees the tariff and the totals from then on. Sessions that closed before stay hidden."                                                                                                                                |
| 2:45–3:00 | Closing card: live demo URL `egerobotics.com/egepay`, GitHub repo, verified contract addresses, logos of BNB Chain and Zama (only if the hackathon allows logo use).                                                | "EgePay is live on BSC testnet with verified contracts. Next comes signed metering, per-fleet tariffs and a real confidential stablecoin on mainnet. Charging payments that settle on-chain and stay private. Thanks for watching."                                                         |

## Notes for the edit

- **Opening shot.** `docs/video/make-opening.sh` downloads the stock clips and renders `media/opening.mp4`
  (1920×1080, 15 s, no audio). `media/` is git-ignored. The clips are under the
  [Pexels license](https://www.pexels.com/license/): free to use and edit, no attribution required, but no
  endorsement by the people or brands shown may be implied. They are listed in the script and under "Credits"
  below.

- **Captions.** Burn in short captions for the key facts: "encrypted in your browser", "FHE: tariff × energy on
  ciphertexts", "only handles on-chain", "decrypted with your signature only".
- **0:15–0:35 graphic.** The red table shows what a public chain would expose. Label it on screen as an
  illustration, so viewers do not take it for EgePay data.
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
