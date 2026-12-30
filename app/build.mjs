import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
import { bscTestnet as zama } from "@zama-fhe/sdk/chains";
const deployment = JSON.parse(read("../deployments/bsc-testnet.json"));
if (
  zama.id !== 97 ||
  deployment.chainId !== 97 ||
  deployment.rpc !== zama.network ||
  deployment.acl !== zama.aclContractAddress ||
  deployment.registry !== zama.registryAddress ||
  deployment.kms !== zama.kmsContractAddress ||
  deployment.inputVerifier !== zama.inputVerifierContractAddress
)
  throw Error("SDK and chain 97 deployment differ");
const receipts = JSON.parse(read("src/app/demo/receipts.json"));
if (
  createHash("sha256").update(JSON.stringify(receipts)).digest("hex") !==
  "2aa1bd1b5d7d4b4ea22ff9b899081ba57ecb50431b0cd1d0c90b87e26555e9f9"
)
  throw Error("Recorded receipts changed");
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/demo", { recursive: true });
writeFileSync("dist/deployment.json", read("../deployments/bsc-testnet.json"));
writeFileSync("dist/receipts.json", JSON.stringify(receipts));
await build({
  entryPoints: ["src/main.tsx", "src/live.tsx"],
  bundle: true,
  minify: true,
  loader: { ".woff2": "file" },
  outdir: "dist",
  legalComments: "inline",
});
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Explore encrypted distributor rebates on BSC Testnet with Zama FHE. Check 54 receipts and try a local settlement."><title>RebateSeal · Confidential rebates</title><link rel="stylesheet" href="/main.css">
<body><div id="root">Enable JavaScript to review RebateSeal.</div><script src="/main.js"></script></body></html>`;
for (const path of ["index.html", "demo/index.html"])
  writeFileSync("dist/" + path, html);
mkdirSync("dist/live", { recursive: true });
writeFileSync(
  "dist/live/index.html",
  html
    .replaceAll("/main.", "/live.")
    .replace("Confidential rebates", "Live Testnet")
    .replace(
      "Explore encrypted distributor rebates on BSC Testnet with Zama FHE. Check 54 receipts and try a local settlement.",
      "Inspect RebateSeal pools, account permissions and transaction confirmations on BSC Testnet.",
    ),
);
writeFileSync("dist/404.html", '<a href="/">Open settlement review</a>');
const credits = read("../README.md").match(
  /## Dependencies and acknowledgements\n([\s\S]*?)\n## License\n/,
);
if (!credits) throw Error("Missing dependency and provenance notices");
writeFileSync(
  "dist/notices.txt",
  read("../LICENSE") +
    "\n" +
    "Dependencies and acknowledgements\n" +
    credits[1]
      .replace(/\[([^\]]+)\]\((?:soldeer\.lock|app\/package-lock\.json)\)/g, "$1")
      .replace("### Provenance", "Provenance") +
    "\n" +
    [
      "react",
      "react-dom",
      "scheduler",
      "viem",
      "abitype",
      "ox",
      "@noble/curves",
      "@noble/hashes",
      "@scure/base",
      "@scure/bip32",
      "@scure/bip39",
      "isows",
      "ws",
      "@fontsource-variable/ibm-plex-sans",
      "@fontsource/ibm-plex-mono",
    ]
      .map((name) => name + "\n" + read("node_modules/" + name + "/LICENSE"))
      .join("\n"),
);
writeFileSync(
  "dist/_headers",
  `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src https://bsc-testnet.bnbchain.org; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
  Cache-Control: no-store
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`,
);
