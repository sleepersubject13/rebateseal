import { getAddress, type EIP1193Provider, type Address } from "viem";
import { requireValid, ReviewError } from "./domain.ts";
export type Provider = EIP1193Provider;
export function injected() {
  return (window as Window & { ethereum?: Provider }).ethereum;
}
export async function identity(p: Provider, account: Address) {
  const [chain, accounts] = await Promise.all([
    p.request({ method: "eth_chainId" }),
    p.request({ method: "eth_accounts" }),
  ]);
  requireValid(
    Number(chain) === 97 && accounts[0] && getAddress(accounts[0]) === account,
    "Account or network changed. Reconnect.",
  );
}
// Only the connection button may request accounts. Even an SDK cache miss
// cannot forward a signing prompt to this read-only adapter.
export function restricted(p: Provider, active: () => boolean) {
  async function request({ method }: { method: string }) {
    requireValid(active(), "Private session ended.");
    requireValid(method === "eth_accounts" || method === "eth_chainId", "Wallet operation blocked.");
    const result = await p.request({ method });
    requireValid(active(), "Private session ended.");
    return result;
  }
  return { request, on: p.on.bind(p), removeListener: p.removeListener.bind(p) } as Provider;
}
export function supported() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof Worker !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    !!crypto.subtle
  );
}
export async function bounded<T>(work: Promise<T>, ms = 60000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ReviewError("Operation timed out. Session closed.")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
