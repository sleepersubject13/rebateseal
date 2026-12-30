// Inject fixtures into the test build only. All 24 requests per case terminate in the browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { getAddress, toHex, decodeFunctionData } from "viem";
import { poolAbi, factoryAbi } from "./src/lib/abi.ts";
import { participantServer } from "./participant.mjs";
const origin = "http://127.0.0.1:4107";
const fixture = `
 const who=i=>'0x'+String(i).repeat(40);
 const hash=i=>'0x'+String(i).padStart(64,'0');
 const supplier=who(1), distributors=[who(2),who(3),who(4)];
 const s=()=>window.step;
 export const factory='0x59c92a4f736a858ba80b9ba73982f57ef72904af',token=who(7),underlying=who(8),acl=who(9),RPC='http://127.0.0.1:4107';
 export const head=async()=>({number:100n,timestamp:BigInt(Math.floor(Date.now()/1000))});
 export const network=async()=>{};
 export const lookup=async()=>who(0);
 export const operatorAbi=[{type:"function",name:"setOperator",inputs:[{type:"address"},{type:"uint48"}],outputs:[],stateMutability:"nonpayable"}];
 export const external=[];
 export const snapshot=async(p,account)=>{
 const i=s();
 const stage=i<9?0:i===9?1:i<14?3:i<17?6:i===17?7:i<21?8:i===21?9:i===22?10:i===23?11:12;
 const time=i<10?1100n:i<13?3200n:6000n;
 return {pool:who(5),number:100n,time,account,stage,origin:i>=22?10:0,resume:0n,role:account===supplier?'Supplier':'Distributor',supplier,distributors,
 budget:1400000000n,caps:[1500,1000,1000],cutoff:2800n,start:3100n,end:4900n,shipped:[i>4,i>5,i>6],operator:i>=8,reported:i>10+distributors.indexOf(account),key:window.key,
 creation:20n,creationTx:hash(4),funding:hash(91),fields:{},mask:({15:1,16:3,19:1,20:3})[i]??0};
 };
 export const checkAcl=async()=>{};
 export const client={
 readContract:async({functionName:f})=>f==='balanceOf'?(s()>0&&s()<3?1400000000n:0n):f==='allowance'?(s()===2?1400000000n:0n):hash(s()>=3?5:0),
 getBalance:async()=>10000000000000000n,
 getTransaction:async({hash:h})=>({...window.tx,chainId:97,hash:h,input:window.tx.data,type:'legacy',nonce:Number(window.tx.nonce),gas:BigInt(window.tx.gas),value:0n,gasPrice:200000000n,blockHash:hash(99)}),
 getBlock:async()=>({timestamp:BigInt(Math.floor(Date.now()/1000)),hash:hash(99),transactions:[hash(s())]}),
 waitForTransactionReceipt:async({hash:h})=>({transactionHash:h,status:'success',blockHash:hash(99),gasUsed:30000n,effectiveGasPrice:200000000n,blockNumber:35n})};
`;
for (const scenario of [
  { name: "equal sales", shipments: [1000, 1000, 1000], reports: [1000, 1000, 1000], paid: [200, 200, 200], total: 600, refund: 800 },
  { name: "documented trial", shipments: [1500, 1000, 1000], reports: [1200, 1000, 999], paid: [240, 200, 0], total: 440, refund: 960 },
]) test(scenario.name + ": four profiles reconcile 24 intercepted requests", async (t) => {
  const js = (
    await build({
      entryPoints: ["src/participant/page.tsx"],
      write: false,
      bundle: true,
      outdir: "memory",
      external: ["node:url"],
      loader: { ".woff2": "file" },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [
        {
          name: "intercepts",
          setup(b) {
            b.onLoad({ filter: /gateway\.ts$/ }, () => ({
              contents: fixture,
              loader: "ts",
            }));
            b.onLoad({ filter: /monitor\.ts$/ }, () => ({
              contents: "export const discover=async()=>({});",
              loader: "ts",
            }));
            b.onLoad({ filter: /crypto\.ts$/ }, () => ({
              contents: `export const input=async(_session,s,op,value)=>{
   window.lastInput={account:s.account,op,value:Number(value)};
   return {proof:"0x1234",handle:s.funding,ok:op==="confirmFunding"?true:undefined};
 };
 // Explicit response fixtures. Solidity arithmetic is tested in DocumentedTrial.t.sol.
 export const privateRead=async(session,s)=>{
   if(s.role==="Supplier"){
     const returned=BigInt(window.scenario.refund)*1000000n;
     return {statement:BigInt(window.scenario.total)*1000000n,credit:1400000000n,depositReceipt:1400000000n,firstReturn:returned,secondReturn:0n,returned,unreturned:0n,entitlement:returned};
   }
   const paid=BigInt(window.scenario.paid[s.distributors.indexOf(s.account)])*1000000n;
   return {first:paid,second:0n,paid,due:paid,unpaid:0n,paidInFull:paid?1n:0n};
 };`,
              loader: "ts",
            }));
            b.onLoad({ filter: /execute\.ts$/ }, ({ path }) => ({
              loader: "ts",
              contents: readFileSync(path, "utf8").replace(
                /const simulation\s*=[\s\S]*?export async function connect/,
                "const simulation={getChainId:async()=>97,getGasPrice:async()=>100000000n,getTransactionCount:async({address})=>window.sent.filter(tx=>tx.from===address).length,call:async()=>{},estimateGas:async()=>30000n}; export async function connect",
              ),
            }));
          },
        },
      ],
    })
  ).outputFiles.find((f) => f.path.endsWith(".js")).contents;
  const server = await participantServer();
  await new Promise((r) => server.listen(4107, "127.0.0.1", r));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const who = (i) => "0x" + String(i).repeat(40);
  const errors = [];
  const pages = [];
  const click = (p, name) => p.getByRole("button", { name }).first().click();
  const code = "demo2026",
    key = toHex("Trial/" + code, { size: 32 });
  for (let i = 1; i <= 4; i++) {
    const p = await browser.newPage({
      viewport: { width: i === 1 ? 1366 : 390, height: 930 },
    });
    pages.push(p);
    p.setDefaultTimeout(4800);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) => {
      const url = r.request().url();
      if (!url.startsWith(origin + "/")) {
        errors.push("outgoing request");
        return r.abort();
      }
      if (url === origin + "/page.js")
        return r.fulfill({
          body: Buffer.from(js),
          contentType: "text/javascript",
        });
      return r.continue();
    });
    await p.addInitScript(
      ({ account, key, scenario }) => {
        window.scenario = scenario;
        window.key = key;
        window.step = 0;
        window.sent = [];
        window.reject = true;
        window.ethereum = {
          on() {},
          removeListener() {},
          async request({ method, params }) {
            if (method === "eth_chainId") return "0x61";
            if (["eth_accounts", "eth_requestAccounts"].includes(method))
              return [account];
            if (
              method !== "eth_sendTransaction" ||
              params[0].from !== account ||
              params[0].chainId !== "0x61" ||
              params[0].value !== "0x0"
            )
              throw Error("Wrong operation");
            if (window.reject) {
              window.rejectedNonce = Number(params[0].nonce);
              window.reject = false;
              throw { code: 4001 };
            }
            window.tx = params[0];
            window.sent.push(window.tx);
            window.step++;
            return "0x" + String(window.step).padStart(64, "0");
          },
        };
      },
      { account: who(i), key, scenario },
    );
    await p.goto(origin);
    await click(p, "BSC Testnet trial");
    await click(p, "Connect one");
    await p.getByLabel("Shared trial").fill(code);
    if (i !== 1)
      await p
        .getByLabel("Factory creation hash")
        .fill("0x" + "4".padStart(64, "0"));
  }
  const names = [
    "mint",
    "approve",
    "wrap",
    "create",
    "recordShipment",
    "recordShipment",
    "recordShipment",
    "setOperator",
    "fund",
    "confirmFunding",
    "submitSales",
    "submitSales",
    "submitSales",
    "close",
    "pay",
    "pay",
    "pay",
    "startRetry",
    "pay",
    "pay",
    "pay",
    "seal",
    "attemptReturn",
    "attemptReturn",
  ];
  for (let i = 0; i < 24; i++) {
    const p = pages[i >= 10 && i < 13 ? i - 9 : 0];
    await p.evaluate((n) => (window.step = n), i);
    if (i === 0) await click(p, "Check supplier");
    else if (i >= 10 && i <= 13) await click(p, "Load or refresh");
    if (i === 3)
      for (let j = 0; j < 3; j++)
        await p.getByLabel("Distributor " + "ABC"[j]).fill(who(j + 2));
    const index = i >= 10 && i < 13 ? i - 9 : 0;
    const expectedNonce = index ? 0 : i >= 13 ? i - 3 : i;
    const units = index ? scenario.reports[index - 1] : scenario.shipments[i - 4];
    if (units !== undefined)
      await p.getByLabel("Synthetic whole units").fill(String(units));
    try {
      if (await p.evaluate(() => window.reject)) {
        await click(p, /Prepare ·/);
        await click(p, "Review in wallet");
        await p.getByText(/declined/).waitFor();
        assert.equal(await p.evaluate(() => window.rejectedNonce), expectedNonce);
        assert.equal(await p.evaluate(() => window.sent.length), expectedNonce);
      }
      await click(p, /Prepare ·/);
      await click(p, "Review in wallet");
      await p.getByText(/Confirmed and checked/).waitFor();
      const tx = await p.evaluate(() => window.tx);
      assert.equal(tx.from, who(index + 1));
      assert.equal(Number(tx.nonce), expectedNonce);
      if (units !== undefined) {
        const input = await p.evaluate(() => window.lastInput);
        assert.equal(input.account, tx.from);
        assert.equal(input.value, units);
        assert.equal(input.op.split(" ")[0], names[i]);
      }
      if (i >= 3 && i !== 7)
        assert.equal(
          decodeFunctionData({
            abi: i === 3 ? factoryAbi : poolAbi,
            data: tx.data,
          }).functionName,
          names[i],
        );
    } catch (e) {
      console.log(
        i,
        names[i],
        errors,
        (await p.locator("main").innerText()).slice(-550),
      );
      throw e;
    }
  }
  for (const [i, p] of pages.entries()) {
    await p.evaluate(() => (window.step = 24));
    await click(p, "Load or refresh");
    await click(p, "Request my private");
    await p
      .getByText(i === 0 ? "Entitlement returned" : scenario.paid[i - 1] ? "Paid in full" : "No rebate due", {
        exact: true,
      })
      .waitFor();
    const fields = i === 0
      ? [["Final paid statement", scenario.total], ["Validated returns", scenario.refund]]
      : [["Validated payments", scenario.paid[i - 1]], ["Outstanding", 0]];
    for (const [label, value] of fields)
      assert.equal(await p.locator(".results").getByText(label + " · " + value + ".00", {exact:true}).count(), 1);
    await click(p, "Clear results");
    assert.equal(await p.locator(".results").count(), 0);
    assert.equal(await p.evaluate(() => window.sent.length), i === 0 ? 21 : 1);
  }
  assert.deepEqual(errors, []);
});
