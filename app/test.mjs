import { chromium } from "@playwright/test";
import { server } from "./preview.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { settle } from "./src/model.ts";
import { destination } from "./src/chain.ts";
import c from "../deployments/bsc-testnet.json" with { type: "json" };
import rows from "./src/app/demo/receipts.json" with { type: "json" };
test("boundaries, retry and withholding", () => {
  for (const [sales, due] of [
    [0, 0],
    [999, 0],
    [1000, 200],
    [4999, 999.8],
    [5000, 2000],
    [6000, 2200],
  ]) {
    for (const pass of ["Full", "Half", "Zero", "Neither pass"]) {
      const m = settle(sales, true, pass);
      assert.equal(m.due, due);
      assert.equal(m.paid + m.unpaid, due);
      assert.equal(m.released, !due || pass !== "Neither pass");
      assert.equal(m.refund, m.released ? 2800 - due : 0);
      assert.equal(settle(sales, false, pass).released, false);
    }
  }
});
const hex = (n) => "0x" + n.toString(16),
  w = (n) =>
    (typeof n === "string" ? n : hex(n))
      .slice(2)
      .toLowerCase()
      .padStart(64, "0");
test("judge site", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const width of [320, 390, 1280])
    await t.test(String(width), async () => {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() =>
        Object.defineProperty(window, "ethereum", {
          get() {
            throw Error("wallet access");
          },
        }),
      );
      let mode = "ok",
        p,
        requests = 0;
      await page.route("**/*", (route) => {
        const r = route.request();
        if (r.url().startsWith("http://127.0.0.1:")) return route.continue();
        requests++;
        assert.equal(r.url(), c.rpc + "/");
        if (mode === "offline") return route.abort();
        return route.fulfill({
          json: r
            .postDataJSON()
            .map(({ method, id, params }, i) => {
              let result;
              if (method === "eth_chainId")
                result = mode === "wrong" ? "0x1" : "0x61";
              else if (method === "eth_blockNumber") result = hex(200000000);
              else if (method === "eth_call") {
                const values =
                  params[0].to === c.acl
                    ? [0, 1, 1, mode === "acl" ? 1 : 0, 0, 0]
                    : [
                        p.pool,
                        12,
                        mode === "origin"
                          ? 4
                          : p.returnOrigin === "Sealed"
                            ? 10
                            : 4,
                        c.wrapper,
                        p.budgetMicro,
                        p.caps[0],
                      ];
                result =
                  "0x" +
                  w(values[i]) +
                  (i === 5 && params[0].to !== c.acl
                    ? w(1) + w(0).repeat(9)
                    : "");
              } else {
                assert.equal(method, "eth_getTransactionReceipt");
                const k = rows.findIndex((x) => x.hash === params[0]),
                  x = rows[k],
                  pool = c.periods.find((q) => q.first === x.seq);
                result = {
                  transactionHash: x.hash,
                  blockNumber: hex(x.block),
                  status: mode === "bad" ? "0x0" : "0x1",
                  from: c.actors[c.senderRole[k]],
                  to: destination(x),
                  contractAddress: c.factory,
                  gasUsed: hex(c.gasUsed[k]),
                  effectiveGasPrice: hex(c.gasPriceWei),
                  logs: pool
                    ? [
                        {
                          address: c.factory,
                          data: "0x" + w(pool.pool),
                          topics: [
                            "",
                            "0x" + w(c.actors.Supplier),
                            "0x" +
                              Buffer.from(pool.key)
                                .toString("hex")
                                .padEnd(64, "0"),
                          ],
                        },
                      ]
                    : [],
                };
              }
              return { id, result, jsonrpc: "2.0" };
            })
            .reverse(),
        });
      });
      await page.goto(
        "http://127.0.0.1:" +
          server.address().port +
          (width === 390 ? "/demo/" : "/"),
      );
      const click = (name) =>
          page.getByRole("button", { name }).first().click(),
        see = (re) => page.getByText(re).first().waitFor();
      const fit = async () =>
        assert(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll("dialog[open]")].every(
                (e) => e.scrollWidth <= e.clientWidth,
              ),
          ),
        );
      for (const scenario of ["all", "one", "debt"]) {
        for (const x of [
          "Try the local",
          "Create practice",
          "Record shipments",
          "Open reporting",
        ])
          await click(x);
        if (scenario === "one")
          await page.locator("select").last().selectOption("one");
        await fit();
        await click("Close reporting");
        if (scenario === "debt")
          await page.locator("select").selectOption("Neither pass");
        await click("Run first");
        await click("Run second");
        assert(await page.getByText("Finish returns").isDisabled());
        await click("Distributor A");
        await see(/Allowed/);
        for (const x of ["Distributor B", "Supplier", "Outsider"]) {
          await click(x);
          await see(/Denied/);
          assert.equal(await page.getByText(/Allowed/).count(), 0);
        }
        await click("Finish returns");
        await see(scenario === "all" ? /2600 paid/ : /Statement withheld/);
        await click("Back");
        await click("Restart");
        await click("View historical");
      }
      assert.equal(requests, 0);
      for (p of c.periods) {
        await click(p.title);
        await fit();
        await click("Check testnet");
        await see(/Block 200000000/);
        await click("Transaction receipts");
        await fit();
        assert.equal(
          await page.locator('a[href*="/tx/"]').count(),
          p.last - p.first + 1,
        );
        await click("Shared setup");
        assert.equal(await page.locator('a[href*="/tx/"]').count(), 4);
        await page.keyboard.press("Escape");
        await click("Privacy checks");
        await click("Close details");
      }
      await click("Verify all");
      await see(/54 of 54 matched/);
      for (mode of ["bad", "origin", "acl", "wrong", "offline"]) {
        await click(mode === "bad" ? "Verify all" : "Check testnet");
        await page
          .locator(".live [role=status] p")
          .nth(mode === "bad" ? 1 : 0)
          .filter({ hasText: mode === "offline" ? /Cannot verify/ : /differs/ })
          .waitFor();
      }
      assert.deepEqual(errors, []);
      await page.close();
    });
});
