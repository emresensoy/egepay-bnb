'use client';

import { useDecryptValues } from '@zama-fhe/react-sdk';
import { isEncryptedValueZero, NotEntitledError } from '@zama-fhe/sdk';
import type { Address, Hex } from 'viem';

import { useStePay } from '@/lib/stepay';

/**
 * Shows an encrypted on-chain value: locked until the user signs a decryption permit, then the cleartext if the
 * contract granted this account access, or "not shared with you" if it did not. Decryption happens for this
 * account only, through the relayer (or the local cleartext stack); nothing is decrypted on-chain.
 */
export function Encrypted({
  handle,
  contract,
  format,
}: {
  handle: Hex | undefined;
  contract: Address;
  format: (value: bigint) => string;
}) {
  const { unlocked } = useStePay();
  // A zero handle is a value the contract never set, which FHE operations treat as 0.
  const zero = handle !== undefined && isEncryptedValueZero(handle);
  const enabled = unlocked && handle !== undefined && !zero;
  const { data, error, isPending } = useDecryptValues(
    enabled ? [{ encryptedValue: handle, contractAddress: contract }] : [],
    { enabled },
  );

  if (handle === undefined) return <span className="muted">…</span>;
  if (zero) return <span className="clear">{format(0n)}</span>;
  if (!unlocked) {
    return (
      <span className="locked" title={`ciphertext handle ${handle}`}>
        encrypted
      </span>
    );
  }
  if (error) {
    return error instanceof NotEntitledError || error.cause instanceof NotEntitledError ? (
      <span className="denied" title="The contract did not grant this account access to this value.">
        not shared with you
      </span>
    ) : (
      <span className="denied" title={error.message}>
        decryption failed
      </span>
    );
  }
  if (isPending) return <span className="muted">decrypting…</span>;
  const value = data?.[handle];
  return <span className="clear">{typeof value === 'bigint' ? format(value) : String(value)}</span>;
}
