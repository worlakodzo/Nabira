// End-to-end smoke test in a real browser (your installed Chrome; no browser download).
//   npm run test:e2e                         # against http://localhost:3000
//   BASE_URL=https://… npm run test:e2e      # against a deployment
// Fails on any uncaught page error or failed check. Creates its own sandbox.

import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const results = [];
const pageErrors = [];

const browser = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADED !== "1" });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.on("pageerror", (e) => pageErrors.push(e.message));
page.setDefaultTimeout(20000);

async function check(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`  ✓ ${name} (${Date.now() - t}ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message.split("\n")[0] });
    console.log(`  ✗ ${name}\n      ${e.message.split("\n")[0]}`);
    await page.screenshot({ path: `e2e/failure-${results.length}.png` }).catch(() => {});
  }
}

/** Calls the API from inside the page, so the sandbox cookie is sent. */
const api = (path, init) =>
  page.evaluate(
    async ([p, i]) => {
      const r = await fetch(p, { ...i, headers: i?.body ? { "content-type": "application/json" } : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [path, init],
  );

async function worldId() {
  return (await api("/api/sandbox")).body.world_id;
}

async function stepUntil(state, max = 40) {
  const w = await worldId();
  for (let i = 0; i < max; i++) {
    const runs = (await api(`/api/w/${w}/runs?limit=1`)).body.runs;
    if (runs[0]?.state === state) return runs[0];
    await api(`/api/w/${w}/simulator`, { method: "POST", body: JSON.stringify({ action: "step" }) });
  }
  throw new Error(`run never reached ${state}`);
}

console.log(`Nabira e2e against ${BASE}`);

await check("Live page renders the canvas and the feed", async () => {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.getByText("Procurement Agent", { exact: true }).first().waitFor();
  await page.getByText("Matrix: suppliers").waitFor();
  await page.getByText("What's happening").waitFor();
});

await check("How this works can be hidden and reopened", async () => {
  const panel = page.getByRole("heading", { name: "How this works" });
  if (await panel.count()) {
    await page.getByRole("button", { name: "Hide" }).click();
    await page.getByRole("button", { name: "How this works" }).click();
    await panel.waitFor();
  }
});

await check("Sidebar: rail at 1440px, peeks on hover, pins and remembers", async () => {
  const side = page.locator("aside.nb-side");
  const width = async () => Math.round((await side.boundingBox()).width);
  await page.evaluate(() => localStorage.removeItem("nabira.sidebar"));
  await page.reload();
  await side.waitFor();
  if ((await page.evaluate(() => document.documentElement.dataset.sidebar)) !== "collapsed") throw new Error("not collapsed by default at 1440px");
  if ((await width()) > 70) throw new Error(`rail is ${await width()}px wide`);
  await side.hover();
  await page.waitForTimeout(500);
  if ((await width()) < 230) throw new Error("did not peek on hover");
  await page.getByRole("button", { name: "Pin sidebar open" }).click();
  await page.mouse.move(900, 500);
  await page.waitForTimeout(500);
  if ((await width()) < 230) throw new Error("pinned sidebar closed");
  await page.reload();
  if ((await page.evaluate(() => document.documentElement.dataset.sidebar)) !== "pinned") throw new Error("pin not remembered");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.mouse.move(900, 500);
  await page.waitForTimeout(500);
  if ((await width()) > 70) throw new Error("did not collapse");
});

await check("Sidebar: pinned by default on a large screen (1600px)", async () => {
  const big = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await big.goto(BASE);
  const mode = await big.evaluate(() => document.documentElement.dataset.sidebar);
  await big.close();
  if (mode !== "pinned") throw new Error(`expected pinned, got ${mode}`);
});

await check("Theme switch sets dark and back to light", async () => {
  await page.getByRole("radio", { name: "Dark" }).click();
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark") throw new Error("not dark");
  await page.getByRole("radio", { name: "Light" }).click();
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "light") throw new Error("not light");
});

await check("Agent page: Try it ↔ Activity does not crash (regression)", async () => {
  await page.goto(`${BASE}/agents/inventory`);
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Try it" }).click();
    await page.getByPlaceholder("Message this agent…").waitFor();
    await page.getByRole("button", { name: "Activity" }).click();
  }
  if (await page.getByText("This part of the page hit a problem").count()) throw new Error("error boundary shown");
});

await check("Open a sandbox from the top bar", async () => {
  await page.goto(BASE);
  await page.getByRole("tab", { name: "My sandbox" }).click();
  await page.getByRole("tab", { name: "My sandbox", selected: true }).waitFor();
  let w = null;
  for (let i = 0; i < 20 && !w; i++) {
    w = await worldId();
    if (!w) await page.waitForTimeout(250);
  }
  if (!w) throw new Error("no sandbox cookie");
  const r = await api(`/api/w/${w}`, { method: "PATCH", body: JSON.stringify({ settings: { stepDelayMs: 0, autoApproveDelaySeconds: 0, simDaySeconds: 1 } }) });
  if (r.status !== 200) throw new Error(`settings ${r.status}`);
});

await check("Sell cement down to its reorder point from the Live controls", async () => {
  await page.goto(BASE);
  const select = page.getByLabel("Item to sell");
  await select.waitFor();
  const cement = await select.locator("option", { hasText: "Portland cement" }).getAttribute("value");
  await select.selectOption(cement);
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Sell once" }).click();
    await page.waitForTimeout(400);
  }
  await stepUntil("awaiting_approval");
});

await check("Approve the purchase on the run page", async () => {
  await page.goto(`${BASE}/purchasing?tab=approvals`);
  await page.getByText(/Approve \d+ bags of Portland cement/).click();
  await page.getByRole("button", { name: /^Approve GHS/ }).click();
  await page.getByText("by you").first().waitFor();
  await stepUntil("awaiting_goods_receipt");
});

await check("Quick Confirm receipt from the inbox completes the run", async () => {
  await page.goto(`${BASE}/purchasing?tab=approvals`);
  await page.getByRole("button", { name: "Confirm receipt" }).first().click();
  await stepUntil("completed");
  await page.goto(`${BASE}/inventory`);
  await page.getByText("Portland cement 42.5R, 50kg bag").waitFor();
});

await check("Add an item to the internal inventory", async () => {
  await page.getByRole("button", { name: "Add item" }).click();
  const m = page.getByRole("dialog");
  await m.getByLabel("Name").fill("Floor tile 30x30");
  await m.getByLabel("SKU").fill("TILE-E2E");
  await m.getByLabel("Unit", { exact: true }).fill("boxes");
  await m.getByLabel("In stock now").fill("40");
  await m.getByLabel("Unit cost (GHS)").fill("55");
  await m.getByLabel("Reorder point").fill("10");
  await m.getByLabel("Target level").fill("50");
  await m.getByRole("button", { name: "Add item" }).click();
  await page.getByText("TILE-E2E").waitFor();
});

await check("Import a CSV from Integrations", async () => {
  await page.goto(`${BASE}/integrations`);
  await page.getByRole("button", { name: "Upload CSV" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "e2e.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("sku,name,unit,quantity,reorder_point,target_level,unit_cost\nE2E-1,Test item,units,20,5,30,10\nBAD SKU,x,u,1,1,5,1\n"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Import" }).click();
  await page.getByText(/1 new, 0 updated/).waitFor();
  await page.getByText(/Line 3/).waitFor();
  await page.getByRole("button", { name: "Done" }).click();
});

await check("Settings: switch to fully autonomous and back to internal inventory", async () => {
  await page.locator("header").getByRole("button", { name: "Settings" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("radio", { name: /Nabira inventory/ }).click();
  await d.getByRole("button", { name: /Approvals/ }).click();
  await d.getByRole("radio", { name: /Fully autonomous/ }).click();
  await d.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Fully autonomous").first().waitFor();
});

await check("No uncaught page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "));
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
