# X thread draft

Posted as a single long post: https://x.com/emresensoy/status/2134665645375557969. The thread below is kept as an
alternative. Each post is under 280 characters; X counts every URL as 23. Paragraphs are single lines so they paste cleanly.

**1/8**

EV fleets pay for charging every day. Put those payments on a public chain and you publish their routes, energy use and the tariffs they negotiated.

We built EgePay: EV charging payments on @BNBCHAIN where the numbers stay encrypted, powered by @zama FHE. 🧵

**2/8**

The problem: on a public ledger anyone can read how many kWh each fleet charged, where, at what price, and what every charge-point operator earns.

That is why this market still runs on closed roaming platforms and monthly invoices.

**3/8**

How EgePay works:
• the owner sets the tariff, encrypted in the browser
• the charger's gateway reports each meter reading encrypted
• FHE computes cost = tariff × energy on ciphertexts
• it settles from the driver's encrypted escrow in a confidential ERC-7984 token

**4/8**

On the explorer you see that a session happened, never a number: no kWh, no price, no amount.

If the escrow is short, the contract pays 0 and records the debt instead of reverting, so outsiders can't tell a short balance from a paid session.

**5/8**

Each party decrypts only its own values with one free signature:
• driver: their energy, cost, debt, escrow
• owner: tariff, income, lifetime energy
• auditor (optional): what the owner shares while they are appointed
• gateway: writes readings, never reads totals or money

**6/8**

It runs end to end on BNB Smart Chain testnet, with verified contracts and Zama's relayer: register → wrap USDC → encrypted deposit → encrypted meter reports → stop and pay → per-role decryption.

Try it: https://www.egerobotics.com/egepay/

**7/8**

Honest limits: the gateway knows the individual readings it encrypts, there is one tariff per charger, and session times are public.

Next: meter readings signed in a secure element, per-fleet tariffs, encrypted pre-authorisation and a real confidential stablecoin on mainnet.

**8/8**

Built for the BNB Privacy Hackathon, Zama track "Confidential Onchain Finance".

Code: https://github.com/emresensoy/egepay-bnb Demo video: https://youtu.be/QCcsJo3I12s

Thanks @BNBCHAIN and @zama for the tooling. Feedback welcome.

---

# Single long post (X Premium)

Alternative to the thread above, for one long post. The timeline shows about the first 280 characters before "Show
more", so the opening paragraph carries the whole pitch. Attach the video to this post.

EV fleets pay for charging every day. On a public chain, those payments would publish their routes, energy use and tariffs.

EgePay keeps them encrypted: EV charging payments on @BNBCHAIN, powered by @zama FHE. Live on BSC testnet 👇

The problem

On a public ledger anyone can read how many kWh each fleet charged, where, at what price, and what every charge-point operator earns. Competitors get your routes and your pricing for free. That is why this market still runs on closed roaming platforms and monthly invoices.

How it works

• The charge-point owner sets the tariff, encrypted in the browser.
• The charger's gateway reports every meter reading encrypted.
• The contract computes cost = tariff × energy on ciphertexts with FHE.
• It settles from the driver's encrypted escrow in a confidential ERC-7984 token.

On the explorer you see that a session happened, never a number: no kWh, no price, no amount. If the escrow is short, the contract pays 0 and records the debt instead of reverting, so nobody outside can tell a short balance from a paid session.

Who sees what

• Driver: their own energy, cost, debt and escrow.
• Owner: tariff, income and lifetime energy per charger.
• Auditor (optional, appointed by the owner): what is shared while appointed.
• Gateway: writes readings, never reads totals or money.

Each party decrypts with one free signature, in their own browser.

What runs today

Three verified contracts on BNB Smart Chain testnet, Zama's relayer, a gateway CLI that simulates a charger, and a web app with owner, driver and auditor views. Full flow: register → wrap USDC → encrypted deposit → encrypted meter reports → stop and pay → per-role decryption.

Honest limits

The gateway knows the individual readings it encrypts. There is one tariff per charger. Session start and stop times are public.

Next

Meter readings signed in a secure element, per-fleet tariffs, an encrypted pre-authorisation hold, and a real confidential stablecoin on mainnet.

Try it: https://www.egerobotics.com/egepay/
Code: https://github.com/emresensoy/egepay-bnb

Built for the BNB Privacy Hackathon, Zama track "Confidential Onchain Finance". Feedback welcome.
