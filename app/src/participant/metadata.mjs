// SPDX-License-Identifier: BSD-3-Clause-Clear
import { decodeAbiParameters } from "viem";
const endpoint = "https://ethereum-sepolia-rpc.publicnode.com";
const target = "0x77389113d7000ecbcfc2bded57202f5f46109934";
const selectors = {
  "0x0d8e6e2c": "getVersion",
  "0xd52f10eb": "getActiveKeyId",
  "0xbaff211e": "getActiveCrsId",
  "0x936608ae": "getKeyMaterials",
  "0xc55b8724": "getCrsMaterials",
};
const materialId = {
  getKeyMaterials: "getActiveKeyId",
  getCrsMaterials: "getActiveCrsId",
};
function must(ok, reason) {
  if (!ok) throw Error(reason);
}
export function gate(transport = fetch) {
  const entries = new Map(),
    seen = new Set();
  let stopped = false;
  async function rpc(q) {
    try {
      must(!stopped, "stopped");
      must(
        Object.keys(q).every((k) => k === "method" || k === "params"),
        "unexpected fields",
      );
      const { method, params = [] } = q;
      must(Array.isArray(params), "invalid params");
      let name, body;
      if (method === "eth_chainId") {
        must(!params.length, "chain parameters");
        name = method;
        body = [];
      } else {
        must(
          method === "eth_call" &&
            params.length === 2 &&
            params[1] === "latest",
          "invalid method or block",
        );
        must(entries.get("eth_chainId") === 11155111, "network not verified");
        const { to, data } = params[0];
        must(
          Object.keys(params[0]).sort().join(",") === "data,to" &&
            to.toLowerCase() === target,
          "target or extra fields",
        );
        must(
          typeof data === "string" && /^0x[0-9a-f]+$/.test(data),
          "data encoding",
        );
        const sel = data.slice(0, 10);
        name = selectors[sel];
        must(!!name, "selector");
        if (materialId[name]) {
          const active = entries.get(materialId[name]);
          must(
            !!active &&
              entries.has("getVersion") &&
              data === sel + active.slice(2),
            "material id",
          );
        } else must(data === sel, "extra calldata");
        body = [{ to: target, data }, "latest"];
      }
      must(!seen.has(name), "duplicate");
      seen.add(name);
      const id = seen.size;
      const r = await transport(endpoint, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params: body }),
        signal: AbortSignal.timeout(15000),
      });
      must(r.ok, "metadata HTTP " + r.status);
      const result = await r.json();
      must(
        result.jsonrpc === "2.0" &&
          result.id === id &&
          !result.error &&
          typeof result.result === "string",
        "invalid RPC result",
      );
      const v = result.result;
      must(!stopped && /^0x[0-9a-fA-F]+$/.test(v), "invalid response");
      if (name === "eth_chainId") {
        must(v.toLowerCase() === "0xaa36a7", "wrong chain");
        entries.set(name, 11155111);
      } else if (name === "getVersion") {
        const [s] = decodeAbiParameters([{ type: "string" }], v);
        must(
          /^KMSGeneration v?[0-9]+\.[0-9]+\.[0-9]+/.test(s),
          "unexpected version",
        );
        entries.set(name, s);
      } else if (materialId[name]) {
        must(v.length > 66, "missing materials");
        entries.set(name, "received");
      } else {
        must(v.length === 66 && BigInt(v) > 0n, "invalid active id");
        entries.set(name, v.toLowerCase());
      }
      return v;
    } catch (e) {
      stopped = true;
      throw e;
    }
  }
  return {
    rpc,
    summary: () => ({
      stopped,
      done: Object.fromEntries(entries),
      attempted: [...seen],
    }),
  };
}
