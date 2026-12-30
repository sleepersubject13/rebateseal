import { chromium } from "@playwright/test";
import { server } from "./preview.mjs";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import axe from "axe-core";
import config from "../deployments/bsc-testnet.json" with { type: "json" };

// Only the intercepted test bundle supplies synthetic snapshots. No production test route.
async function componentBundle() {
  const js = await build({
    entryPoints: ["src/live.tsx"],
    bundle: true,
    write: false,
    outdir: "memory",
    loader: { ".woff2": "file" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "isolated-period",
        setup(b) {
          b.onLoad({ filter: /gateway\.ts$/ }, ({ path }) => ({
            loader: "ts",
            contents:
              readFileSync(path, "utf8").replace(
                "export async function snapshot(",
                "async function realSnapshot(",
              ) +
              `
 export async function snapshot(p,account){
 const roles=window.testRoles;
 const distributors=[roles.A,roles.B,roles.C];
 const role=identify(p.supplier,distributors,account);
 if(window.fail) throw Error("offline");
 return {...p,pool:p.expected,role,account,distributors,stage:window.stage,origin:window.stage===12?10:0,mask:window.stage===12?7:0,fields:role==="Supplier"?{credit:p.creationTx}:role==="Distributor"?{sales:p.creationTx}:{},reported:false,operator:false,shipped:[true,true,true],time:100n,cutoff:85n,start:95n,end:105n,number:500n,budget:1200000000n,caps:[1000,1000,1000],tx:p.creationTx}
 }`,
          }));
        },
      },
    ],
  });
  return js.outputFiles.find((x) => x.path.endsWith("live.js")).text;
}
test("Live Testnet and Explore", async (t) => {
  const fixture = await componentBundle();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const width of [320, 390, 1366])
    await t.test(String(width), async () => {
      const page = await browser.newPage({ viewport: { width, height: 950 } });
      page.setDefaultTimeout(4500);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      let useFixture = false;
      await page.route("**/*", (r) => {
        const url = r.request().url();
        if (url === root + "/live.js" && useFixture)
          return r.fulfill({
            contentType: "application/javascript",
            body: fixture,
          });
        if (url.startsWith(root + "/")) return r.continue();
        if (!url.startsWith(config.rpc + "/"))
          errors.push("unexpected external origin");
        return r.abort();
      });
      await page.addInitScript((roles) => {
        window.testRoles = roles;
        window.stage = 12;
        window.mode = "ok";
        window.calls = [];
        const events = {};
        window.emit = (name) => [...(events[name] ?? [])].forEach((f) => f());
        window.inject = () => {
          window.ethereum = {
            on(name, fn) {
              (events[name] ??= new Set()).add(fn);
            },
            removeListener(name, fn) {
              events[name]?.delete(fn);
            },
            async request({ method }) {
              window.calls.push(method);
              if (method === "eth_chainId")
                return window.mode === "wrong" ? "0x1" : "0x61";
              if (method === "eth_requestAccounts" && window.mode === "reject")
                throw { code: 4001 };
              if (method === "eth_requestAccounts" && window.mode === "wait")
                await new Promise((r) => (window.resume = r));
              if (["eth_accounts", "eth_requestAccounts"].includes(method))
                return [roles.Supplier, roles.A, roles.Deployer];
              throw Error("unexpected wallet operation");
            },
          };
        };
      }, config.actors);
      const click = (name) =>
        page.getByRole("button", { name }).first().click();
      const see = (name) => page.getByText(name).first().waitFor();
      const fit = async () =>
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      async function access(name) {
        await fit();
        if (width === 390) return;
        await page.evaluate(axe.source);
        const issues = await page.evaluate(async () =>
          (
            await window.axe.run({
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
              },
            })
          ).violations.map((x) => [
            x.id,
            x.nodes.slice(0, 3).map((y) => y.target),
          ]),
        );
        if (issues.length) errors.push([name, issues]);
      }
      await page.goto(root + "/");
      await see("Settlement review");
      await access("Explore");
      await click("A alone");
      await page
        .locator("#replay")
        .getByText("Withheld", { exact: true })
        .waitFor();
      await click("No reports");
      assert.match(
        await page.locator("#replay").innerText(),
        /3,200.00 returned/,
      );
      await click("Unpaid balance");
      assert.match(
        await page.locator("#replay").innerText(),
        /2,200.00 outstanding/,
      );
      await page.locator("#replay summary").click();
      await access("Contract comparison");
      await page.locator("#replay summary").click();
      await click("Try the local");
      await access("Practice");
      await page.getByRole("link", { name: "Live Testnet" }).click();
      await see("Live data unavailable");
      await access("RPC unavailable");
      await click("Connect wallet");
      await see(/No injected wallet/);
      await page.evaluate(() => {
        window.inject();
        window.mode = "wrong";
      });
      await click("Connect wallet");
      await see(/Unsupported network/);
      assert.deepEqual(await page.evaluate(() => window.calls), [
        "eth_chainId",
      ]);
      await page.evaluate(() => (window.mode = "reject"));
      await click("Connect wallet");
      await see(/declined/);
      await page.evaluate(() => (window.mode = "wait"));
      await click("Connect wallet");
      await see(/Waiting for wallet/);
      await page.waitForFunction(() => !!window.resume);
      await page.evaluate(() => window.resume());
      await see("Disconnect");
      await click("Disconnect");
      useFixture = true;
      await page.reload();
      await see("Period ledger");
      await access("Live");
      await click("Check transaction");
      await see(/Request unavailable/);
      await page.getByLabel("Transaction hash").fill("0x1234");
      await click("Check transaction");
      await see(/32-byte transaction/);
      await page.evaluate(() => window.inject());
      await click("Connect wallet");
      await see("Supplier statement");
      await access("Supplier");
      await click("Verify my access");
      await see(/Request unavailable/);
      const choose = (who) =>
        page
          .getByLabel("Account", { exact: true })
          .selectOption(config.actors[who]);
      await page.evaluate(() => (window.stage = 3));
      await choose("A");
      await see("My claim");
      await click("submitSales");
      await page.getByLabel("Synthetic units").fill("1234");
      await click("Validate input");
      await see(/Valid euint32/);
      await access("Distributor");
      await choose("Deployer");
      await see("Public access only");
      assert.equal(await page.getByText(/1234 base/).count(), 0);
      await page.evaluate(() => window.emit("accountsChanged"));
      await see(/Wallet changed/);
      await click("Connect wallet");
      await see("Disconnect");
      await page.evaluate(() => window.emit("chainChanged"));
      await see(/Wallet changed/);
      await page.evaluate(() => (window.fail = true));
      await click("Refresh");
      await see("Live data unavailable");
      await page.evaluate(() => (window.fail = false));
      await click("Refresh");
      await see("Period ledger");
      await click("Find pool");
      await page.getByLabel("Factory transaction").fill("wrong");
      await click("Load from receipt");
      await see(/32-byte transaction/);
      await fit();
      assert(
        await page.evaluate(() =>
          window.calls.every((x) =>
            ["eth_requestAccounts", "eth_chainId", "eth_accounts"].includes(x),
          ),
        ),
      );
      assert.deepEqual(errors, []);
      await page.close();
    });
});
