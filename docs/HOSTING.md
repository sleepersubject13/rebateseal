# Static hosting

The public site uses two esbuild entries with directory indexes. No server functions, API secrets, RPC tokens, environment variables or wallet configuration files are needed. The BSC Testnet endpoint is pinned in the deployment manifest. The browser sends reads directly. Keep `participant.mjs` and the participant workspace on loopback. The static site includes the five synthetic contract outputs only. Never mount a participant session or a signing service on this origin.

## Build and routes

Use Node.js 26.13.1 and npm 11.20.0. At the repository root run `cd app && npm ci --ignore-scripts && npm run build`. Publish only the resulting `app/dist` directory from the repository root, or upload the contents of the prebuilt website ZIP. Host it at the root of a dedicated HTTPS origin. The included [Cloudflare Pages configuration](../wrangler.toml) points to the build output. Other static hosts can serve the same files.

| Path | Expected response |
|---|---|
| `/` and `/demo/` | Explore and practice |
| `/live/` | BSC Testnet ledger, checks and account tools |
| `/deployment.json`, `/receipts.json`, `/notices.txt` | Public addresses, receipt data and licenses |
| Unknown path | HTTP 404 |

Preserve directory indexes and trailing-slash redirects. Do not use a single-page fallback. Honor the generated `_headers` file or configure equivalent headers. The policy restricts scripts, CSS and fonts to the site and permits connections only to the testnet RPC. Cross-origin frames, camera, microphone, geolocation and third-party scripts are unnecessary. Disable injected analytics and script rewriting. Serve JS, CSS, JSON and WOFF2 with their correct content types.

## Checks and rollback

Open each route signed out and reload it directly. Check the response status, content type, content security policy and cache policy. Verify the privacy dialog opens and closes by keyboard. Check a pool, its creation receipt and a shipment access list. Confirm that Explore works with RPC blocked. An ordinary visit must never cause a wallet prompt. Check a narrow viewport and a desktop browser. Use a current browser with BigInt, native dialogs, Fetch and AbortSignal timeout and composition support. Automated coverage is Chromium. A mobile viewport does not establish native mobile-wallet compatibility.

Keep the previous verified static deployment available. To roll back, restore that complete deployment or re-upload its complete verified archive. Do not mix entry pages and bundles between versions. Purge stale CDN responses and repeat the route and RPC checks. Static rollback never changes contract state.
