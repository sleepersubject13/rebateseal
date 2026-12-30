// SPDX-License-Identifier: BSD-3-Clause-Clear
import { build } from "esbuild";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { basename } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1:4107";
export function parameters(raw) {
  const match = /^\/replay\/(0|[1-9][0-9]{0,4})\/([0-3])\/([0-3])$/.exec(raw);
  if (!match || Number(match[1]) > 10000)
    throw Error("Invalid synthetic inputs");
  return {
    REBATE_SAMPLE: match[1],
    REBATE_REPORTS: match[2],
    REBATE_FILL: match[3],
  };
}
export async function replay(fields) {
  const { stdout } = await promisify(execFile)(
    "forge",
    [
      "test",
      "--offline",
      "--match-contract",
      "^ParticipantReplayTest$",
      "--match-test",
      "^test_localSettlement",
      "-vv",
      "--color",
      "never",
    ],
    {
      cwd: root,
      timeout: 90000,
      env: { HOME: process.env.HOME, PATH: process.env.PATH, ...fields },
    },
  );
  const entries = [
    ...stdout.matchAll(
      /^\s+(eligible|due|first|second|paid|debt|statement|refund|locked): (\d+)\s*$/gm,
    ),
  ].map(([, k, v]) => [k, v]);
  const result = Object.fromEntries(entries);
  if (
    !stdout.includes("[PASS] test_localSettlement") ||
    !stdout.includes("1 passed; 0 failed") ||
    Object.keys(result).length !== 9
  )
    throw Error("No verified output");
  return result;
}
export async function participantServer() {
  const { outputFiles } = await build({
    entryPoints: ["src/participant/page.tsx"],
    bundle: true,
    minify: true,
    platform: "browser",
    external: ["node:url"],
    write: false,
    outdir: "memory",
    loader: { ".woff2": "file" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const files = new Map(
    outputFiles.map((f) => ["/" + basename(f.path), f.contents]),
  );
  files.set(
    "/",
    Buffer.from(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RebateSeal · Participant</title><link rel="stylesheet" href="/page.css"><body><div id="root"></div><script src="/page.js"></script></body></html>',
    ),
  );
  let busy = false;
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; font-src 'self'; worker-src 'self' blob:; connect-src 'self' https://bsc-testnet.bnbchain.org https://relayer.testnet.zama.org https://ethereum-sepolia-rpc.publicnode.com https://zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com data: blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method === "POST" && req.url.startsWith("/replay/")) {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["x-rebateseal"] !== "local"
      )
        return res.writeHead(403).end();
      let fields;
      try {
        fields = parameters(req.url);
      } catch {
        return res.writeHead(400).end();
      }
      if (busy) return res.writeHead(409).end();
      busy = true;
      try {
        const results = await replay(fields);
        return res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(results));
      } catch {
        return res.writeHead(500).end();
      } finally {
        busy = false;
      }
    }
    if (req.method !== "GET" || !files.has(req.url))
      return res.writeHead(404).end();
    const mime =
      req.url === "/"
        ? "text/html"
        : req.url.endsWith(".woff2")
          ? "font/woff2"
          : req.url.endsWith(".css")
            ? "text/css"
            : "text/javascript";
    res.writeHead(200, { "Content-Type": mime }).end(files.get(req.url));
  });
}
if (import.meta.main)
  (await participantServer()).listen(4107, "127.0.0.1", () =>
    console.log("RebateSeal participant · http://127.0.0.1:4107/"),
  );
