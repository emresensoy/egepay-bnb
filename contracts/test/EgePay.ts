import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { network } from 'hardhat';
import { type Address, getAddress, type Hex, zeroAddress } from 'viem';

const connection = await network.create();
const { fhevm, viem } = connection;
const publicClient = await viem.getPublicClient();
const [deployer, owner, owner2, renter, renter2, gateway, gateway2, auditor, outsider] = await viem.getWalletClients();

const UINT32_MAX = 2n ** 32n - 1n;
const PRICE = 1_000n; // token base units per usage unit
const FAR_FUTURE = 2 ** 40; // operator expiry, Unix seconds

type Wallet = typeof owner;

async function deploy() {
  const token = await viem.deployContract('ConfidentialTokenMock');
  const registry = await viem.deployContract('MachineRegistry');
  const meter = await viem.deployContract('UsageMeter', [registry.address]);
  const billing = await viem.deployContract('EgePayBilling', [token.address, registry.address, meter.address]);
  await registry.write.setBilling([billing.address]);
  await meter.write.setBilling([billing.address]);
  return { token, registry, meter, billing };
}

let c: Awaited<ReturnType<typeof deploy>>;

function encrypt(value: bigint, contractAddress: Address, user: Wallet) {
  return fhevm.helpers.encryptUint64({ value, contractAddress, userAddress: user.account.address });
}

function decrypt(handle: Hex, contractAddress: Address, user: Wallet) {
  return fhevm.helpers.decryptUint64({ euint64: handle, contractAddress, userAddress: user.account.address });
}

async function assertCannotDecrypt(handle: Hex, contractAddress: Address, user: Wallet) {
  await assert.rejects(decrypt(handle, contractAddress, user), `${user.account.address} must not decrypt ${handle}`);
}

async function registerMachine(machineOwner: Wallet, machineGateway: Wallet, price: bigint): Promise<bigint> {
  const enc = await encrypt(price, c.registry.address, machineOwner);
  await c.registry.write.registerMachine(
    [machineGateway.account.address, enc.externalEuint64, enc.inputProof, 'ipfs://machine'],
    { account: machineOwner.account },
  );
  return c.registry.read.machineCount();
}

async function fundEscrow(who: Wallet, minted: bigint, deposited: bigint) {
  if (minted > 0n) await c.token.write.mint([who.account.address, minted]);
  await c.token.write.setOperator([c.billing.address, FAR_FUTURE], { account: who.account });
  const enc = await encrypt(deposited, c.billing.address, who);
  return c.billing.write.deposit([enc.externalEuint64, enc.inputProof], { account: who.account });
}

async function report(machineId: bigint, from: Wallet, units: bigint) {
  const enc = await encrypt(units, c.meter.address, from);
  return c.meter.write.reportUsage([machineId, enc.externalEuint64, enc.inputProof], { account: from.account });
}

async function startSession(machineId: bigint, who: Wallet): Promise<bigint> {
  await c.billing.write.startSession([machineId], { account: who.account });
  return c.billing.read.sessionCount();
}

const escrowOf = async (who: Wallet) =>
  decrypt(await c.billing.read.escrowOf([who.account.address]), c.billing.address, who);
const balanceOf = async (who: Wallet) =>
  decrypt(await c.token.read.confidentialBalanceOf([who.account.address]), c.token.address, who);
const amountsOf = async (sessionId: bigint) => {
  const [usage, cost, outstanding] = await c.billing.read.sessionAmounts([sessionId]);
  return { usage, cost, outstanding };
};

/** Asserts that every log the billing contract emitted in `hash` carries no data: amounts never appear in events. */
async function assertBillingEventsCarryNoData(hash: Hex) {
  const receipt = await publicClient.getTransactionReceipt({ hash });
  const logs = receipt.logs.filter((log) => log.address.toLowerCase() === c.billing.address.toLowerCase());
  assert.ok(logs.length > 0);
  for (const log of logs) assert.equal(log.data, '0x');
}

beforeEach(async () => {
  c = await deploy();
});

void describe('MachineRegistry', () => {
  void it('stores an encrypted price only the owner and approved renters can decrypt', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    const price = await c.registry.read.unitPrice([id]);

    assert.equal(await decrypt(price, c.registry.address, owner), PRICE);
    await assertCannotDecrypt(price, c.registry.address, renter);
    await assertCannotDecrypt(price, c.registry.address, gateway);
    await assertCannotDecrypt(price, c.registry.address, outsider);

    await c.registry.write.approveRenter([id, renter.account.address], { account: owner.account });
    assert.equal(await decrypt(price, c.registry.address, renter), PRICE);
    await assertCannotDecrypt(price, c.registry.address, outsider);
  });

  void it('shares a new price with approved renters but not with revoked ones', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([id, renter.account.address], { account: owner.account });
    await c.registry.write.approveRenter([id, renter2.account.address], { account: owner.account });
    await c.registry.write.revokeRenter([id, renter2.account.address], { account: owner.account });

    const enc = await encrypt(2_500n, c.registry.address, owner);
    await c.registry.write.setUnitPrice([id, enc.externalEuint64, enc.inputProof], { account: owner.account });
    const price = await c.registry.read.unitPrice([id]);

    assert.equal(await decrypt(price, c.registry.address, renter), 2_500n);
    await assertCannotDecrypt(price, c.registry.address, renter2);
    assert.deepEqual(await c.registry.read.renters([id]), [getAddress(renter.account.address)]);
  });

  void it('clamps the price so price * usage cannot overflow', async () => {
    const id = await registerMachine(owner, gateway, 2n ** 63n);
    assert.equal(await decrypt(await c.registry.read.unitPrice([id]), c.registry.address, owner), UINT32_MAX);
  });

  void it('restricts machine management to its owner and wiring to the deployer', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    const enc = await encrypt(1n, c.registry.address, outsider);
    await viem.assertions.revertWithCustomError(
      c.registry.write.setUnitPrice([id, enc.externalEuint64, enc.inputProof], { account: outsider.account }),
      c.registry,
      'NotMachineOwner',
    );
    await viem.assertions.revertWithCustomError(
      c.registry.write.approveRenter([id, outsider.account.address], { account: outsider.account }),
      c.registry,
      'NotMachineOwner',
    );
    await viem.assertions.revertWithCustomError(
      c.registry.write.setBilling([outsider.account.address]),
      c.registry,
      'BillingAlreadySet',
    );
    await viem.assertions.revertWithCustomError(
      c.meter.write.setBilling([outsider.account.address], { account: outsider.account }),
      c.meter,
      'NotDeployer',
    );
  });
});

void describe('UsageMeter', () => {
  void it('accepts readings only from the machine gateway during a session', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([id, renter.account.address], { account: owner.account });

    await viem.assertions.revertWithCustomError(report(id, gateway, 5n), c.meter, 'MeterNotOpen');
    await startSession(id, renter);
    await viem.assertions.revertWithCustomError(report(id, outsider, 5n), c.meter, 'NotGateway');
    await viem.assertions.revertWithCustomError(
      c.meter.write.open([id, renter.account.address], { account: outsider.account }),
      c.meter,
      'NotBilling',
    );
  });

  void it('accumulates encrypted usage readable by owner and renter, not by the gateway', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([id, renter.account.address], { account: owner.account });
    await startSession(id, renter);
    await report(id, gateway, 30n);
    await report(id, gateway, 0n); // idle padding report
    await report(id, gateway, 12n);

    const usage = await c.meter.read.sessionUsage([id]);
    assert.equal(await decrypt(usage, c.meter.address, owner), 42n);
    assert.equal(await decrypt(usage, c.meter.address, renter), 42n);
    await assertCannotDecrypt(usage, c.meter.address, gateway);
    await assertCannotDecrypt(usage, c.meter.address, outsider);

    const lifetime = await c.meter.read.lifetimeUsage([id]);
    assert.equal(await decrypt(lifetime, c.meter.address, owner), 42n);
    await assertCannotDecrypt(lifetime, c.meter.address, renter);
    assert.equal(await c.meter.read.reportCount([id]), 3n);
  });

  void it('clamps session usage so price * usage cannot overflow', async () => {
    const id = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([id, renter.account.address], { account: owner.account });
    await startSession(id, renter);
    await report(id, gateway, 2n ** 62n);
    await report(id, gateway, UINT32_MAX);
    assert.equal(await decrypt(await c.meter.read.sessionUsage([id]), c.meter.address, owner), UINT32_MAX);
  });
});

void describe('EgePayBilling', () => {
  let machineId: bigint;

  beforeEach(async () => {
    machineId = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([machineId, renter.account.address], { account: owner.account });
  });

  void it('computes cost = price * usage on ciphertexts and pays the owner from escrow', async () => {
    await fundEscrow(renter, 1_000_000n, 500_000n);
    assert.equal(await escrowOf(renter), 500_000n);
    assert.equal(await balanceOf(renter), 500_000n);

    const sessionId = await startSession(machineId, renter);
    await report(machineId, gateway, 30n);
    await report(machineId, gateway, 12n);
    const hash = await c.billing.write.stopSession([sessionId], { account: renter.account });
    await assertBillingEventsCarryNoData(hash);

    const { usage, cost, outstanding } = await amountsOf(sessionId);
    assert.equal(await decrypt(usage, c.billing.address, renter), 42n);
    assert.equal(await decrypt(cost, c.billing.address, renter), 42_000n);
    assert.equal(await decrypt(cost, c.billing.address, owner), 42_000n);
    assert.equal(await decrypt(outstanding, c.billing.address, renter), 0n);
    assert.equal(await escrowOf(renter), 458_000n);
    assert.equal(await balanceOf(owner), 42_000n);
    assert.equal(await decrypt(await c.billing.read.incomeOf([machineId]), c.billing.address, owner), 42_000n);

    await assertCannotDecrypt(cost, c.billing.address, outsider);
    await assertCannotDecrypt(cost, c.billing.address, gateway);
    await assertCannotDecrypt(await c.billing.read.incomeOf([machineId]), c.billing.address, renter);
    await assertCannotDecrypt(await c.billing.read.escrowOf([renter.account.address]), c.billing.address, owner);
  });

  void it('pays nothing on a short escrow, keeps the debt encrypted, and settles after a top-up', async () => {
    await fundEscrow(renter, 100_000n, 10_000n);
    const sessionId = await startSession(machineId, renter);
    await report(machineId, gateway, 42n);
    const hash = await c.billing.write.stopSession([sessionId], { account: owner.account });

    // Same transaction shape and events as a paid settlement: nothing public says it failed.
    await assertBillingEventsCarryNoData(hash);
    const { cost, outstanding } = await amountsOf(sessionId);
    assert.equal(await decrypt(cost, c.billing.address, owner), 42_000n);
    assert.equal(await decrypt(outstanding, c.billing.address, owner), 42_000n);
    assert.equal(await escrowOf(renter), 10_000n);
    assert.equal(await balanceOf(owner), 0n);

    await fundEscrow(renter, 0n, 50_000n);
    await viem.assertions.revertWithCustomError(
      c.billing.write.retrySettlement([sessionId], { account: outsider.account }),
      c.billing,
      'NotSessionRenter',
    );
    await c.billing.write.retrySettlement([sessionId], { account: renter.account });

    assert.equal(await decrypt((await amountsOf(sessionId)).outstanding, c.billing.address, renter), 0n);
    assert.equal(await escrowOf(renter), 18_000n);
    assert.equal(await balanceOf(owner), 42_000n);
    assert.equal(await decrypt(await c.billing.read.incomeOf([machineId]), c.billing.address, owner), 42_000n);
  });

  void it('credits only what the token moved when a deposit exceeds the balance', async () => {
    await fundEscrow(renter, 5_000n, 9_000n);
    assert.equal(await escrowOf(renter), 0n);
    assert.equal(await balanceOf(renter), 5_000n);
  });

  void it('withdraws escrow, and moves nothing when asked for more than the escrow holds', async () => {
    await fundEscrow(renter, 100_000n, 60_000n);

    let enc = await encrypt(70_000n, c.billing.address, renter);
    await c.billing.write.withdraw([enc.externalEuint64, enc.inputProof], { account: renter.account });
    assert.equal(await escrowOf(renter), 60_000n);
    assert.equal(await balanceOf(renter), 40_000n);

    enc = await encrypt(25_000n, c.billing.address, renter);
    await c.billing.write.withdraw([enc.externalEuint64, enc.inputProof], { account: renter.account });
    assert.equal(await escrowOf(renter), 35_000n);
    assert.equal(await balanceOf(renter), 65_000n);
  });

  void it('enforces session rules', async () => {
    await viem.assertions.revertWithCustomError(
      c.billing.write.startSession([machineId], { account: outsider.account }),
      c.billing,
      'RenterNotApproved',
    );
    const sessionId = await startSession(machineId, renter);
    await c.registry.write.approveRenter([machineId, renter2.account.address], { account: owner.account });
    await viem.assertions.revertWithCustomError(
      c.billing.write.startSession([machineId], { account: renter2.account }),
      c.billing,
      'MachineBusy',
    );
    await viem.assertions.revertWithCustomError(
      c.billing.write.stopSession([sessionId], { account: outsider.account }),
      c.billing,
      'NotSessionParty',
    );
    await c.billing.write.stopSession([sessionId], { account: renter.account });
    await viem.assertions.revertWithCustomError(
      c.billing.write.stopSession([sessionId], { account: renter.account }),
      c.billing,
      'SessionNotOpen',
    );

    await c.registry.write.setActive([machineId, false], { account: owner.account });
    await viem.assertions.revertWithCustomError(
      c.billing.write.startSession([machineId], { account: renter.account }),
      c.billing,
      'MachineInactive',
    );
  });

  void it('keeps a session at the price it started with', async () => {
    await fundEscrow(renter, 100_000n, 100_000n);
    const sessionId = await startSession(machineId, renter);
    const enc = await encrypt(5_000n, c.registry.address, owner);
    await c.registry.write.setUnitPrice([machineId, enc.externalEuint64, enc.inputProof], { account: owner.account });
    await report(machineId, gateway, 10n);
    await c.billing.write.stopSession([sessionId], { account: renter.account });
    assert.equal(await decrypt((await amountsOf(sessionId)).cost, c.billing.address, renter), 10_000n);
  });

  void it('isolates machines, owners and renters from each other', async () => {
    const machine2 = await registerMachine(owner2, gateway2, 7n);
    await c.registry.write.approveRenter([machine2, renter2.account.address], { account: owner2.account });
    await fundEscrow(renter, 100_000n, 100_000n);
    await fundEscrow(renter2, 100_000n, 100_000n);

    const s1 = await startSession(machineId, renter);
    const s2 = await startSession(machine2, renter2);
    await viem.assertions.revertWithCustomError(report(machine2, gateway, 1n), c.meter, 'NotGateway');
    await report(machineId, gateway, 3n);
    await report(machine2, gateway2, 100n);
    await c.billing.write.stopSession([s1], { account: renter.account });
    await c.billing.write.stopSession([s2], { account: renter2.account });

    const a1 = await amountsOf(s1);
    const a2 = await amountsOf(s2);
    assert.equal(await decrypt(a1.cost, c.billing.address, renter), 3_000n);
    assert.equal(await decrypt(a2.cost, c.billing.address, renter2), 700n);
    await assertCannotDecrypt(a2.cost, c.billing.address, renter);
    await assertCannotDecrypt(a2.cost, c.billing.address, owner);
    await assertCannotDecrypt(a1.cost, c.billing.address, owner2);

    assert.equal(await escrowOf(renter), 97_000n);
    assert.equal(await escrowOf(renter2), 99_300n);
    await assertCannotDecrypt(await c.billing.read.escrowOf([renter2.account.address]), c.billing.address, renter);
    await assertCannotDecrypt(await c.billing.read.incomeOf([machine2]), c.billing.address, owner);
    assert.equal(await balanceOf(owner), 3_000n);
    assert.equal(await balanceOf(owner2), 700n);
  });

  void it('discloses to an auditor only while granted', async () => {
    await fundEscrow(renter, 100_000n, 100_000n);
    await c.registry.write.setAuditor([machineId, auditor.account.address], { account: owner.account });
    assert.equal(await decrypt(await c.registry.read.unitPrice([machineId]), c.registry.address, auditor), PRICE);

    const s1 = await startSession(machineId, renter);
    await report(machineId, gateway, 4n);
    assert.equal(await decrypt(await c.meter.read.sessionUsage([machineId]), c.meter.address, auditor), 4n);
    await c.billing.write.stopSession([s1], { account: renter.account });
    const firstCost = (await amountsOf(s1)).cost;
    assert.equal(await decrypt(firstCost, c.billing.address, auditor), 4_000n);
    assert.equal(await decrypt(await c.billing.read.incomeOf([machineId]), c.billing.address, auditor), 4_000n);
    await assertCannotDecrypt(await c.billing.read.escrowOf([renter.account.address]), c.billing.address, auditor);

    await c.registry.write.setAuditor([machineId, zeroAddress], { account: owner.account });
    const s2 = await startSession(machineId, renter);
    await report(machineId, gateway, 6n);
    await c.billing.write.stopSession([s2], { account: renter.account });

    await assertCannotDecrypt((await amountsOf(s2)).cost, c.billing.address, auditor);
    await assertCannotDecrypt(await c.billing.read.incomeOf([machineId]), c.billing.address, auditor);
    // FHEVM grants cannot be withdrawn: values disclosed before the revocation stay readable.
    assert.equal(await decrypt(firstCost, c.billing.address, auditor), 4_000n);
  });
});

void it('uses distinct test accounts', () => {
  const addresses = [deployer, owner, owner2, renter, renter2, gateway, gateway2, auditor, outsider].map(
    (w) => w.account.address,
  );
  assert.equal(new Set(addresses).size, addresses.length);
});

// Per-transaction caps read from the BSC testnet HCULimit contract (v0.5.0) on 2026-12-20.
const MAX_HCU_PER_TX = 20_000_000;
const MAX_HCU_DEPTH_PER_TX = 5_000_000;

void describe('HCU budget', () => {
  void it('keeps every FHE transaction within the BSC testnet caps', async () => {
    const machineId = await registerMachine(owner, gateway, PRICE);
    await c.registry.write.approveRenter([machineId, renter.account.address], { account: owner.account });
    await c.registry.write.setAuditor([machineId, auditor.account.address], { account: owner.account });

    const measured: Record<string, Hex> = {};
    measured.deposit = await fundEscrow(renter, 10_000n, 1_000n);
    const sessionId = await startSession(machineId, renter);
    measured.reportUsage = await report(machineId, gateway, 42n);
    measured.stopSession = await c.billing.write.stopSession([sessionId], { account: renter.account });
    await fundEscrow(renter, 0n, 50_000n);
    measured.retrySettlement = await c.billing.write.retrySettlement([sessionId], { account: renter.account });
    const enc = await encrypt(1n, c.billing.address, renter);
    measured.withdraw = await c.billing.write.withdraw([enc.externalEuint64, enc.inputProof], {
      account: renter.account,
    });

    for (const [name, hash] of Object.entries(measured)) {
      const { globalHCU, maxHCUDepth } = await fhevm.computeTransactionHCU(hash);
      console.log(`    HCU ${name}: total ${String(globalHCU)}, depth ${String(maxHCUDepth)}`);
      assert.ok(globalHCU <= MAX_HCU_PER_TX, `${name} total HCU ${String(globalHCU)}`);
      assert.ok(maxHCUDepth <= MAX_HCU_DEPTH_PER_TX, `${name} HCU depth ${String(maxHCUDepth)}`);
    }
  });
});
