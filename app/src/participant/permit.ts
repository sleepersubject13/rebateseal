// SPDX-License-Identifier: BSD-3-Clause-Clear
// Wire format of the pinned SDK. Reject other permit schemas.
import type { PreparedPermit } from "@zama-fhe/sdk";
import { hashTypedData, recoverAddress, type Address, type Hex } from "viem";
import { requireValid } from "../lib/domain.ts";
const verifier = "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478";
export type Disclosure = {
  pool: Address;
  account: Address;
  context: Hex;
  publicKey: Hex;
};
export const primaryType = "UserDecryptRequestVerification";
const domain = {
  name: "Decryption",
  version: "1",
  chainId: "97",
  verifyingContract: verifier,
} as const;
const types = {
  EIP712Domain: [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ],
  UserDecryptRequestVerification: [
    { name: "publicKey", type: "bytes" },
    { name: "contractAddresses", type: "address[]" },
    { name: "startTimestamp", type: "uint256" },
    { name: "durationDays", type: "uint256" },
    { name: "extraData", type: "bytes" },
  ],
} as const;

function exactKeys(value: object, keys: string[]) {
  requireValid(
    Object.keys(value).length === keys.length &&
      keys.every((k) => Object.hasOwn(value, k)),
    "Unexpected permit field.",
  );
}

// Check the pinned SDK's serialized wire format, including the ordered type
// definitions. Never hash arbitrary wallet-supplied types or additional fields.
export function inspectPermit(
  prepared: PreparedPermit,
  d: Disclosure,
  now = Math.floor(Date.now() / 1000),
) {
  const scope = d.pool;
  const { account } = d;
  requireValid(/^0x[0-9a-fA-F]{64}$/.test(d.context));
  exactKeys(prepared, ["version", "signerAddress", "eip712"]);
  requireValid(
    prepared.version === 1 && prepared.signerAddress === account,
    "Unexpected permit signer.",
  );
  const data = prepared.eip712;
  exactKeys(data, ["domain", "primaryType", "types", "message"]);
  exactKeys(data.domain, Object.keys(domain));
  requireValid(
    data.primaryType === primaryType &&
      Object.entries(domain).every(([k, v]) => data.domain[k] === v),
    "Unexpected permit domain or type.",
  );
  exactKeys(data.types, Object.keys(types));
  for (const [name, fields] of Object.entries(types)) {
    const actual = data.types[name];
    requireValid(
      Array.isArray(actual) &&
        actual.length === fields.length &&
        fields.every((f, i) => {
          exactKeys(actual[i], ["name", "type"]);
          return actual[i].name === f.name && actual[i].type === f.type;
        }),
      "Unexpected permit schema.",
    );
  }
  exactKeys(
    data.message,
    types.UserDecryptRequestVerification.map((f) => f.name),
  );
  const {
    publicKey,
    contractAddresses,
    startTimestamp,
    durationDays,
    extraData,
  } = data.message;
  requireValid(
    Array.isArray(contractAddresses) &&
      contractAddresses.length === 1 &&
      contractAddresses[0] === scope,
    "Unexpected permit scope.",
  );
  requireValid(
    typeof startTimestamp === "string" &&
      /^[1-9]\d{0,11}$/.test(startTimestamp) &&
      durationDays === "1",
    "Invalid permit lifetime.",
  );
  const start = Number(startTimestamp);
  requireValid(
    Number.isSafeInteger(now) && start <= now && now - start < 90,
    "Permit start is stale or in the future.",
  );
  // V1 carries one version byte followed by the 32-byte KMS context ID.
  requireValid(
    publicKey === d.publicKey &&
      extraData === "0x01" + d.context.slice(2) &&
      typeof publicKey === "string" &&
      /^0x[\da-fA-F]{1738}$/.test(publicKey) &&
      !/^0x0+$/.test(publicKey) &&
      typeof extraData === "string" &&
      /^0x01[\da-fA-F]{64}$/.test(extraData),
    "Invalid SDK transport key or KMS context.",
  );
  const digest = hashTypedData({
    domain: { ...domain, chainId: 97n },
    primaryType,
    types,
    message: {
      contractAddresses: [scope],
      startTimestamp: BigInt(start),
      durationDays: 1n,
      publicKey: publicKey as Hex,
      extraData: extraData as Hex,
    },
  });
  return { digest, start };
}

export async function checkSigner(
  digest: Hex,
  signature: Hex,
  account: Address,
) {
  requireValid(
    /^0x[0-9a-fA-F]{130}$/.test(signature),
    "Malformed wallet response.",
  );
  const recovered = await recoverAddress({ hash: digest, signature });
  requireValid(
    recovered === account,
    "Recovered signer does not match the active account.",
  );
}

// Check the typed request again after the wallet responds.
export async function verifyResponse(
  prepared: PreparedPermit,
  reviewedDigest: Hex,
  signature: Hex,
  d: Disclosure,
  guard: () => Promise<void>,
) {
  await guard();
  const check = () =>
    requireValid(
      inspectPermit(prepared, d).digest === reviewedDigest,
      "Permit changed after review.",
    );
  check();
  await checkSigner(reviewedDigest, signature, d.account);
  await guard();
  check();
}
