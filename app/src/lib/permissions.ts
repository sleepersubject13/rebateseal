import { zeroHash } from "viem";
import { client, acl, external, type Snapshot } from "./gateway.ts";
import { poolAbi } from "./abi.ts";
import { requireValid } from "./domain.ts";

// Query only public ACL flags. Never request decryption or infer a clear value.
export async function permissions(s: Snapshot, index: number, field: string) {
  requireValid(index >= 0 && index < 3 && Number.isInteger(index));
  requireValid(
    field === "sales" ||
      field === "shipped" ||
      field === "paid" ||
      field === "unpaid",
  );
  const blockNumber = s.number;
  const r = await client.readContract({
    address: s.pool,
    abi: poolAbi,
    functionName: "record",
    args: [s.distributors[index]],
    blockNumber,
  });
  const h = r[field];
  if (h === zeroHash)
    return (
      "No record at block " +
      blockNumber +
      ". An absent record is different from an encrypted zero."
    );
  const policy = { address: acl, abi: external, blockNumber } as const;
  const readers = [s.pool, s.supplier, ...s.distributors];
  const labels = [
    "Pool",
    "Supplier",
    "Distributor A",
    "Distributor B",
    "Distributor C",
  ];
  const [open, ...allowed] = await Promise.all([
    client.readContract({
      ...policy,
      functionName: "isAllowedForDecryption",
      args: [h],
    }),
    ...readers.map((a) =>
      client.readContract({
        ...policy,
        functionName: "isAllowed",
        args: [h, a],
      }),
    ),
  ]);
  const expected = field === "shipped" ? 1 : index + 2;
  const matches =
    !open && allowed.every((flag, i) => flag === (i === 0 || i === expected));
  return (
    (matches
      ? "Matches expected permissions"
      : "Permissions differ from the expected grants") +
    " at block " +
    blockNumber +
    ". Allowed among the five addresses checked: " +
    (labels.filter((_, i) => allowed[i]).join(", ") || "none") +
    ". Public decryption " +
    (open ? "enabled" : "disabled") +
    "."
  );
}
