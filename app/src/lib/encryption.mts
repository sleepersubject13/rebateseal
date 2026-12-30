// SPDX-License-Identifier: BSD-3-Clause-Clear
import type { ZamaSDK } from "@zama-fhe/sdk";
import { getAddress, zeroAddress, zeroHash, type Address } from "viem";

// The participant session owns SDK configuration, role checks and consent.
// No wallet, relayer transport or signing authority is created here.
export async function encryptBound(
  sdk: Pick<ZamaSDK, "encrypt">,
  input: {
    chainId: 97;
    sender: Address;
    pool: Address;
    type: "euint32" | "euint64";
    value: bigint;
  },
  active: () => Promise<void>,
  signal: AbortSignal,
) {
  const { chainId, sender, pool, type, value } = input;
  if (
    chainId !== 97 ||
    getAddress(sender) === zeroAddress ||
    getAddress(pool) === zeroAddress ||
    getAddress(sender) === getAddress(pool)
  )
    throw Error("Invalid input scope");
  if (
    !["euint32", "euint64"].includes(type) ||
    typeof value !== "bigint" ||
    value < 0n ||
    value >= 1n << (type === "euint64" ? 64n : 32n)
  )
    throw Error("Invalid encrypted quantity");
  const guard = async () => {
    signal.throwIfAborted();
    await active();
    signal.throwIfAborted();
  };
  await guard();
  const result = await sdk.encrypt(
    { userAddress: sender, contractAddress: pool, values: [{ type, value }] },
    { signal, timeout: 45000 },
  );
  await guard();
  const [handle] = result.encryptedValues;
  if (
    result.encryptedValues.length !== 1 ||
    handle === zeroHash ||
    !/^0x[0-9a-f]{64}$/i.test(handle) ||
    !/^0x([0-9a-f]{2})+$/i.test(result.inputProof)
  )
    throw Error("Invalid input proof response");
  return result;
}
