import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import axe from "axe-core";
import { participantServer, parameters } from "./participant.mjs";
const origin = "http://127.0.0.1:4107";
test("loopback inputs accept only bounded numbers", () => {
  for (const path of [
    "/replay/10001/3/3",
    "/replay/-1/1/1",
    "/replay/1/4/0",
    "/replay/0/0/0?q=1",
    "/replay/1/0/0/extra",
  ])
    assert.throws(() => parameters(path));
});
test("participant workspace", async (t) => {
  const server = await participantServer();
  await new Promise((r) => server.listen(4107, "127.0.0.1", r));
  t.after(() => server.close());
  assert.equal(
    (await fetch(origin + "/replay/6000/3/1", { method: "POST" })).status,
    403,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const width of [320, 1366])
    await t.test("replay and test account controls at " + width, async () => {
      const p = await browser.newPage({
        viewport: { width, height: 940 },
        serviceWorkers: "block",
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (v) => {
        if (v.type() === "error") console.log(v.text().slice(0, 140));
      });
      p.setDefaultTimeout(9000);
      const external = [];
      await p.route("**/*", (r) => {
        if (
          r
            .request()
            .url()
            .startsWith(origin + "/")
        )
          return r.continue();
        external.push(r.request().url());
        return r.abort();
      });
      await p.goto(origin);
      const click = (name) => p.getByRole("button", { name }).click();
      const see = (t) => p.getByText(t).first().waitFor();
      const audit = async () => {
        await p.evaluate(axe.source);
        const issues = await p.evaluate(async () =>
          (
            await window.axe.run({
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
              },
            })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        );
        assert.deepEqual(issues, []);
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      };
      await click("Run local settlement");
      await see(/2,200.00 paid/);
      await see(/2,600.00/);
      await audit();
      if (process.env.RS_CAPTURE)
        await p.screenshot({
          path: process.env.RS_CAPTURE + "/replay-" + width + ".png",
          fullPage: true,
        });
      await p.getByLabel("Reports").selectOption("1");
      await click("Run local settlement");
      await see("Withheld");
      await p.getByLabel("Reports").selectOption("3");
      await p.getByLabel("A’s first").selectOption("3");
      await click("Run local settlement");
      await see(/2,200.00 unpaid/);
      await click("BSC Testnet trial");
      await audit();
      await click("Connect one");
      await see(/injected test wallet/);
      await p.evaluate(() => {
        window.mode = "wrong";
        window.calls = [];
        const events = new Map();
        const account = "0x0000000000000000000000000000000000000011";
        window.ethereum = {
          on: (k, v) => events.set(k, v),
          removeListener: (k) => events.delete(k),
          request: async ({ method }) => {
            window.calls.push(method);
            if (method === "eth_chainId")
              return window.mode === "wrong" ? "0x1" : "0x61";
            if (method === "eth_requestAccounts" && window.mode === "reject")
              throw { code: 4001 };
            if (["eth_requestAccounts", "eth_accounts"].includes(method))
              return window.mode === "duplicate"
                ? [account, account]
                : [account];
            throw Error("Unexpected prompt");
          },
        };
        window.change = () => events.get("accountsChanged")?.();
      });
      await click("Connect one");
      await see(/Switch to BSC/);
      assert.deepEqual(await p.evaluate(() => window.calls), ["eth_chainId"]);
      for (const [mode, expected] of [
        ["reject", /declined/],
        ["duplicate", /exactly one/],
        ["ok", /Connected. Check/],
      ]) {
        await p.evaluate((m) => (window.mode = m), mode);
        await click("Connect one");
        await see(expected);
      }
      await p.getByLabel("Shared trial").fill("abc");
      await click("Check supplier setup");
      await see(/8 to 16/);
      await audit();
      await p.evaluate(() => window.change());
      await see(/Session closed/);
      assert.equal(
        await p.getByText(/0000000000000000000000000000000000000011/).count(),
        0,
      );
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      await p.close();
    });
});
