// node tools/shots.mjs <outdir> <spec...>   spec = name|url|width|height(optional: 'full')|js(optional, run before the shot)
// Headless Chrome screenshots (2x) of the portal for side-by-side review. Full page unless height is given.
import { spawn } from "node:child_process"; import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const [out, ...specs] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const CH = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", port = 9700 + Math.floor(Math.random() * 200);
const chrome = spawn(CH, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "ws-"))}`, "--hide-scrollbars", "--disable-gpu", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let wsUrl;
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(150); }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const pend = new Map(), L = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } else L.forEach((f) => f(m)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression: expr })).result?.value;
await send("Page.enable"); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
// COOKIES="name=value;name2=value2" COOKIE_URL=https://host  -> signed-in screenshots of the deployed site
if (process.env.COOKIES) for (const kv of process.env.COOKIES.split(";")) { const i = kv.indexOf("="); await send("Network.setCookie", { name: kv.slice(0, i).trim(), value: kv.slice(i + 1).trim(), url: process.env.COOKIE_URL, secure: true, httpOnly: true }); }
for (const spec of specs) {
  const [name, url, w, h, js] = spec.split("|"); const width = +w, mobile = width < 700;
  await send("Emulation.setDeviceMetricsOverride", { width, height: +(h || (mobile ? 844 : 900)), deviceScaleFactor: 2, mobile });
  const loaded = new Promise((r) => L.push((m) => m.method === "Page.loadEventFired" && r()));
  await send("Page.navigate", { url: url.replace(/(#.*)?$/, (m) => (url.includes("?") ? "&" : "?") + "_s=" + encodeURIComponent(name) + (m || "")) }); await loaded; await ev(`document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,500)))`);
  if (js) { await ev(`(async () => { ${js} })()`); await sleep(400); }
  const full = !h;
  const H = full ? await ev(`Math.min(document.documentElement.scrollHeight, 5200)`) : +h;
  const y = full ? 0 : await ev("scrollY");   // a js step may have scrolled; shoot what's on screen
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 82, captureBeyondViewport: full,
    clip: { x: 0, y, width, height: H, scale: 1 } });
  writeFileSync(join(out, name + ".jpg"), Buffer.from(shot.data, "base64")); console.log("shot", name, width, H);
}
ws.close(); chrome.kill(); process.exit(0);
