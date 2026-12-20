# X thread draft

Draft only: do not post until the repository is public and the video is uploaded. Replace `<video>` with the video
link. Each post is under 280 characters; X counts every URL as 23. Paragraphs are single lines so they paste cleanly.

**1/8**

EV fleets pay for charging every day. Put those payments on a public chain and you publish their routes, energy use and the tariffs they negotiated.

We built StePay: EV charging payments on @BNBCHAIN where the numbers stay encrypted, powered by @zama FHE. 🧵

**2/8**

The problem: on a public ledger anyone can read how many kWh each fleet charged, where, at what price, and what every charge-point operator earns.

That is why this market still runs on closed roaming platforms and monthly invoices.

**3/8**

How StePay works:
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

Try it: https://www.egerobotics.com/stepay/

**7/8**

Honest limits: the gateway knows the individual readings it encrypts, there is one tariff per charger, and session times are public.

Next: meter readings signed in a secure element, per-fleet tariffs, encrypted pre-authorisation and a real confidential stablecoin on mainnet.

**8/8**

Built for the BNB Privacy Hackathon, Zama track "Confidential Onchain Finance".

Code: https://github.com/emresensoy/stepay-bnb Demo video: <video>

Thanks @BNBCHAIN and @zama for the tooling. Feedback welcome.
