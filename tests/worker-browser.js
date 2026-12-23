const { createReadStream, existsSync, readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { resolve, sep } = require("node:path");
const { chromium } = require("playwright");
const installDoubles = require("./harness");

// A loopback origin gives the real module service worker a secure context in
// managed Chromium installations that block installing unpacked extensions.
// Only Chrome's extension events and their transport are simulated.
const bridge = `
  const listeners = [];
  const runtime = {
    id: "offline-test",
    onInstalled: { addListener() {} },
    onMessage: { addListener(listener) { listeners.push(listener); } },
  };
  self.chrome = { runtime, contextMenus: { onClicked: { addListener() {} } } };
  self.addEventListener("message", event => {
    event.waitUntil(new Promise(resolve => {
      for (const listener of listeners) {
        listener(event.data, { id: runtime.id, url: "https://github.com/fixture/repo" }, result => {
          event.ports[0].postMessage(result);
          resolve();
        });
      }
    }));
  });
`;

async function browserWithModels(root, html) {
  const manifest = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
  const server = createServer((req, res) => {
    res.setHeader("Content-Security-Policy", manifest.content_security_policy.extension_pages);
    const file = resolve(root, "." + req.url);
    if (req.url === "/fixture/repo") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(html);
    }
    if (req.url.endsWith(".js")) res.setHeader("Content-Type", "text/javascript");
    if (req.url === "/entry.js") {
      return res.end(`import "./bridge.js"; import "./${manifest.background.service_worker}";`);
    }
    if (req.url === "/bridge.js") return res.end(bridge);
    if (!file.startsWith(root + sep) || !existsSync(file) || req.url.endsWith("/")) {
      res.writeHead(404);
      return res.end();
    }
    createReadStream(file).pipe(res);
  });

  const executablePath = process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const browser = await chromium.launch({ executablePath });
  const close = async () => { await browser.close(); server.close(); };
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    const page = await browser.newPage();
    await page.goto(origin + "/fixture/repo");
    await page.evaluate(installDoubles);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/entry.js", { type: "module" });
      const worker = (await navigator.serviceWorker.ready).active;
      test.translate = (text, source) => new Promise((resolve, reject) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = ({ data }) => {
          channel.port1.close();
          if (data.error) reject(new Error(data.error));
          else resolve(data.translated);
        };
        worker.postMessage({ type: "translate", text, source }, [channel.port2]);
      });
    });
    await page.addScriptTag({ url: origin + "/background.js" });
    for (const path of manifest.content_scripts[0].js) {
      await page.addScriptTag({ url: origin + "/" + path });
    }
    return { page, close };
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = browserWithModels;
