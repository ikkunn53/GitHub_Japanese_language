const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { chromium } = require("playwright");
const manifest = require("../extension/manifest.json");
const installDoubles = require("./harness");

const extension = join(__dirname, "../extension");
const multilingual = join(__dirname, "../dist/multilingual");
let browser;

before(async () => {
  const executablePath = process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({ executablePath });
});
after(() => browser?.close());

async function load(t, html, options = {}, root = extension) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto("https://github.com/fixture/repo");
  await page.evaluate(installDoubles, options);
  await page.addScriptTag({ path: join(root, "background.js") });
  await page.evaluate(() => chrome.runtime.onInstalled.fire());
  for (const file of manifest.content_scripts[0].js) {
    await page.addScriptTag({ path: join(root, file) });
  }
  return page;
}

test("only GitHub pages get the context menu entries", async (t) => {
  const page = await load(t, "<p>Not a translation target</p>");
  assert.deepEqual(manifest.content_scripts[0].matches, ["https://github.com/*"]);
  assert.deepEqual(await page.evaluate(() => test.menus.map(m => [m.id, m.documentUrlPatterns])), [
    ["start", ["https://github.com/*"]], ["stop", ["https://github.com/*"]],
    ["bilingual", ["https://github.com/*"]], ["copy", ["https://github.com/*"]],
  ]);
  assert.equal(await page.evaluate(() => test.calls.length), 0);
});

test("prepares each unique source before Start and switches both ways without new translations", async (t) => {
  const page = await load(t, `
    <main>
      <div class="sidebarSection__x"><p class="description__y">  Example project  </p></div>
      <h1><span class="markdownTitle__v">Fix the parser</span><span>#42</span></h1>
      <a data-testid="listitem-title-link" href="/org/repo/pull/42">Fix the parser</a>
      <a data-testid="issue-listitem-title-link">Bug report</a>
      <h1><bdi data-testid="issue-title">Bug report</bdi></h1>
      <a class="discussion-title">How to use</a>
      <div class="react-issue-body"><div class="markdown-body">Issue description</div></div>
      <div class="react-issue-comment"><div class="markdown-body">Tested locally</div></div>
      <div class="comment-body js-comment-body"><a href="/docs">Read more</a></div>
      <div class="review-comment"><div class="markdown-body">Please update</div></div>
    </main>`);
  const original = await page.locator("main").innerHTML();
  await page.waitForFunction(() => test.send("status").done === 8);
  assert.deepEqual(await page.evaluate(() => test.pair), ["en", "ja"]);
  assert.equal(await page.locator("main").getByText(/^訳：/).count(), 0);
  await page.evaluate(() => { test.link = document.querySelector('a[href="/docs"]'); });
  for (let i = 0; i < 3; i++) {
    const translated = await page.evaluate(() => {
      test.click("start");
      return document.querySelector("main").textContent;
    });
    assert.equal(translated.match(/訳：/g).length, 10);
    assert.ok(translated.includes("  訳：Example project  "));
    assert.ok(translated.includes("訳：Fix the parser#42"));
    await page.evaluate(() => test.click("stop"));
    assert.equal(await page.locator("main").innerHTML(), original);
  }
  assert.equal(await page.evaluate(() => test.link === document.querySelector('a[href="/docs"]')), true);
  assert.equal(await page.evaluate(() => test.calls.length), 8);
});

test("leaves UI, unrelated markdown, code, Japanese, references, editors and links intact", async (t) => {
  const page = await load(t, `
    <nav>Pull requests</nav><article class="markdown-body">Welcome to this repo</article>
    <div class="comment-body">
      <p>Thanks @alice for #123 <code>user.name</code></p>
      <pre>git checkout main</pre><a class="user-mention">Alice</a>
      <p>https://example.org/help</p><p>この API は利用できます。</p>
      <kbd>Enter</kbd><span translate="no">Do not touch</span>
      <div contenteditable="true">Still editing</div><button>Send</button>
      <textarea>Pending review</textarea>
    </div>`, { prefs: { japanese: true } });
  await page.waitForFunction(() => test.send("status").done === 1);
  assert.deepEqual(await page.evaluate(() => test.calls), ["Thanks", "for"]);
  assert.equal(await page.locator("p").first().textContent(), "訳：Thanks @alice 訳：for #123 user.name");
});

test("new comments prepare while stopped, obsolete results and off-scope nodes are ignored", async (t) => {
  const page = await load(t, '<h1 class="js-issue-title">Old title</h1>');
  await page.evaluate(() => {
    test.translate = (text) => new Promise(resolve => { test.release = () => resolve("訳：" + text); });
    document.body.insertAdjacentHTML("beforeend", '<div class="comment-body">New reply</div>');
  });
  await page.waitForFunction(() => test.calls.includes("New reply"));
  await page.evaluate(() => {
    test.click("start");
    test.click("stop");
    test.release();
  });
  await page.waitForFunction(() => test.send("status").done === 2);
  assert.equal(await page.locator(".comment-body").innerText(), "New reply");
  await page.evaluate(() => {
    test.click("start");
    document.querySelector("h1").firstChild.data = "Changed title";
  });
  assert.equal(await page.locator(".comment-body").innerText(), "訳：New reply");
  await page.waitForFunction(() => test.calls.includes("Changed title"));
  await page.evaluate(() => {
    test.translate = async text => "訳：" + text;
    document.querySelector("h1").firstChild.data = "Final title";
    test.release();
    chrome.storage.local.set({ comments: false });
  });
  await page.waitForFunction(() => document.querySelector("h1").innerText === "訳：Final title");
  assert.equal(await page.locator(".comment-body").innerText(), "New reply");
  await page.evaluate(() => test.click("stop"));
  assert.equal(await page.locator("h1").innerText(), "Final title");
});

test("README headings, prose and tables prepare by default without the browser Translator API", async t => {
  const page = await load(t, `
    <main>
      <nav>
        <a data-telemetry-action="repo.overview.view_readme">README</a>
        <a data-telemetry-action="repo.overview.view_contributing">Contributing</a>
      </nav>
      <article class="markdown-body entry-content container-lg" itemprop="text">
        <div class="markdown-heading"><h2>How it works</h2></div>
        <p>Android phones and Apple’s devices share the arm64 architecture.</p>
        <ul><li><strong>Real processes.</strong> <code>ikernel</code></li></ul>
        <table><tr><th>Requirement</th><td>Free storage</td></tr></table>
        <pre>example code</pre>
      </article>
    </main>`);
  await page.waitForFunction(() => test.badge === "✓");
  assert.equal(await page.evaluate(() => typeof Translator), "undefined");
  assert.equal(await page.evaluate(() => test.calls.length), 5);
  await page.evaluate(() => test.click("start"));
  assert.equal(await page.locator("h2").innerText(), "訳：How it works");
  assert.equal(await page.locator("td").innerText(), "訳：Free storage");
  assert.equal(await page.locator("code").innerText(), "ikernel");
  assert.equal(await page.locator("pre").innerText(), "example code");
  await page.locator("nav a").last().evaluate(a => a.setAttribute("aria-current", "page"));
  await page.waitForFunction(() => test.send("status").total === 0);
  assert.equal(await page.locator("h2").innerText(), "How it works");
  await page.locator("nav a").last().evaluate(a => a.removeAttribute("aria-current"));
  await page.waitForFunction(() => test.send("status").done === 5);
  assert.equal(await page.locator("h2").innerText(), "訳：How it works");
});

test("a late README preview can be translated without translating other markdown files", async t => {
  const page = await load(t, "<main><article>Quick start</article></main>", { prefs: { japanese: true } });
  await page.evaluate(() => {
    history.pushState({}, "", "/fixture/repo/blob/main/docs/README.md");
    document.querySelector("article").classList.add("markdown-body");
  });
  await page.waitForFunction(() => test.badge === "✓");
  assert.equal(await page.locator("article").innerText(), "訳：Quick start");
  await page.evaluate(() => history.pushState({}, "", "/fixture/repo/blob/main/docs/guide.md"));
  await page.waitForFunction(() => test.send("status").total === 0);
  assert.equal(await page.locator("article").innerText(), "Quick start");
});

test("a missing model is reported separately from no targets and can be retried", async t => {
  const page = await load(t, '<div class="comment-body">Untouched</div>', { engineError: true });
  await page.evaluate(() => test.click("start"));
  await page.waitForFunction(() => test.send("status").state === "error");
  assert.equal(await page.evaluate(() => test.send("status").total), 1);
  assert.equal(await page.locator("div").textContent(), "Untouched");
  await page.evaluate(() => { test.engineError = false; test.send("retry"); });
  await page.waitForFunction(() => test.badge === "✓");
  assert.equal(await page.locator("div").textContent(), "訳：Untouched");
});

test("a failed job keeps the original, continues with other jobs and can retry safely", async (t) => {
  const page = await load(t, "<main></main>", { prefs: { japanese: true } });
  await page.evaluate(() => {
    test.translate = async text => {
      if (text === "Broken") return "";
      return "訳：<b>Text only</b>";
    };
    document.querySelector("main").innerHTML = '<div class="comment-body"><p>Broken</p><p>Next</p></div>';
  });
  await page.waitForFunction(() => test.send("status").failed === 1 && test.send("status").done === 1);
  assert.deepEqual(await page.locator("p").allTextContents(), ["Broken", "訳：<b>Text only</b>"]);
  assert.equal(await page.locator("b").count(), 0);
  await page.evaluate(() => { test.translate = async () => "再試行"; test.send("retry"); });
  await page.waitForFunction(() => test.send("status").done === 2);
  assert.deepEqual(await page.evaluate(() => test.calls), ["Broken", "Next", "Broken"]);
});

test("Turbo caches originals and comments keep warming after a full body swap", async (t) => {
  const page = await load(t, '<div data-testid="issue-title">First issue</div>', { prefs: { japanese: true } });
  await page.waitForFunction(() => test.send("status").done === 1);
  const cached = await page.evaluate(() => {
    document.dispatchEvent(new Event("turbo:before-cache"));
    const text = document.querySelector("div").textContent;
    document.body = document.createElement("body");
    document.dispatchEvent(new Event("turbo:load"));
    return text;
  });
  assert.equal(cached, "First issue");
  await page.waitForFunction(() => test.send("status").total === 0);
  await page.evaluate(() => {
    document.body.innerHTML = '<div data-testid="comment-body">Discussion reply</div>';
  });
  await page.waitForFunction(() => document.querySelector("div").textContent === "訳：Discussion reply");
  await page.evaluate(() => document.querySelector("div").removeAttribute("data-testid"));
  await page.waitForFunction(() => document.querySelector("div").textContent === "Discussion reply");
  assert.deepEqual(await page.evaluate(() => test.calls), ["First issue", "Discussion reply"]);
});

test("popup shows readiness, switches prepared text and saves scope preferences", async (t) => {
  const html = readFileSync(join(extension, manifest.action.default_popup), "utf8");
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  const page = await load(t, body + '<p itemprop="description">About this project</p>');
  await page.addScriptTag({ path: join(extension, "popup.js") });
  await page.waitForFunction(() => document.querySelector("#state").textContent === "切り替え準備完了");
  await page.locator("#japanese").click();
  const about = page.locator("[itemprop=description]");
  assert.equal(await about.innerText(), "訳：About this project");
  await page.locator("[name=about]").click();
  await page.waitForFunction(() => test.send("status").total === 0);
  assert.equal(await about.innerText(), "About this project");
  assert.deepEqual(await page.evaluate(() => test.prefs), { japanese: true, about: false });
});

test("Alt temporarily shows one original, Alt+J switches and skips editors", async t => {
  const page = await load(t, '<div class="comment-body"><p>First reply</p><p>Second reply</p></div><textarea></textarea>', {
    prefs: { japanese: true },
  });
  await page.waitForFunction(() => test.badge === "✓");
  const paragraphs = page.locator("p");
  await paragraphs.first().hover();
  await page.keyboard.down("Alt");
  assert.deepEqual(await paragraphs.allTextContents(), ["First reply", "訳：Second reply"]);
  await paragraphs.last().hover();
  assert.deepEqual(await paragraphs.allTextContents(), ["訳：First reply", "Second reply"]);
  await page.keyboard.up("Alt");
  assert.equal(await paragraphs.last().textContent(), "訳：Second reply");
  await page.keyboard.press("Alt+j");
  assert.deepEqual(await paragraphs.allTextContents(), ["First reply", "Second reply"]);
  await page.keyboard.press("Alt+j");
  await page.locator("textarea").focus();
  await page.keyboard.press("Alt+j");
  assert.equal(await paragraphs.first().textContent(), "訳：First reply");
  assert.equal(await page.evaluate(() => test.calls.length), 2);
});

test("bilingual rows and original copy retain inline code, links and the page's own nodes", async t => {
  const page = await load(t, `
    <div class="comment-body"><p>See <a href="/doc">our docs</a> for <code>npm test</code>.</p></div>
  `);
  const p = page.locator("p");
  const original = await p.innerHTML();
  await page.waitForFunction(() => test.badge === "✓");
  await page.evaluate(() => test.click("bilingual"));
  assert.equal(await page.locator("[data-ghjp-line]").textContent(), "訳：See 訳：our docs 訳：for npm test.");
  assert.equal(await page.locator("a").innerText(), "our docs");
  await page.evaluate(() => document.dispatchEvent(new Event("turbo:load")));
  await page.waitForTimeout(140);
  assert.equal(await page.locator("[data-ghjp-line]").count(), 1);
  await page.evaluate(() => test.click("start"));
  assert.equal(await page.locator("a").innerText(), "訳：our docs");
  await page.locator("a").click({ button: "right" });
  await page.evaluate(() => test.click("copy"));
  assert.equal(await page.evaluate(() => test.copied), "See our docs for npm test.");
  await page.evaluate(() => test.click("stop"));
  assert.equal(await p.innerHTML(), original);
  assert.equal(await page.evaluate(() => test.calls.length), 3);
});

test("user-defined terms are literal, case insensitive and limited to word boundaries", async t => {
  const page = await load(t, '<div class="comment-body">Check C++ and Node.js before MERGE or merger</div>', {
    prefs: { terms: "C++\nNode.js, merge", japanese: true },
  });
  await page.waitForFunction(() => test.badge === "✓");
  assert.deepEqual(await page.evaluate(() => test.calls), ["Check", "and", "before", "or merger"]);
  assert.equal(await page.locator(".comment-body").innerText(),
    "訳：Check C++ 訳：and Node.js 訳：before MERGE 訳：or merger");
  await page.evaluate(() => chrome.storage.local.set({ terms: "" }));
  await page.waitForFunction(() => test.calls.length === 5);
  assert.equal(await page.evaluate(() => test.calls.at(-1)), "Check C++ and Node.js before MERGE or merger");
});

test("explicit README opt-out and optional scopes continue to protect code and diffs", async t => {
  const page = await load(t, `
    <article class="markdown-body entry-content" itemprop="text">
      <h1>Getting started</h1><pre>run this command</pre>
    </article>
    <section id="release-1"><div class="markdown-body">Change log</div></section>
    <div data-testid="commit-row-item"><h4><a href="/a/b/commit/123">Fix bug</a></h4></div>
    <div class="blob-code"><span class="commit-message">do not translate</span></div>
  `, { prefs: { japanese: true, readme: false } });
  assert.equal(await page.evaluate(() => test.send("status").readmeDisabled), true);
  assert.equal(await page.evaluate(() => test.send("status").total), 0);
  await page.evaluate(() => chrome.storage.local.set({ readme: true, releases: true, commits: true }));
  await page.waitForFunction(() => test.send("status").done === 3);
  assert.deepEqual(await page.evaluate(() => test.calls), ["Getting started", "Change log", "Fix bug"]);
  await page.evaluate(() => chrome.storage.local.set({ releases: false }));
  await page.waitForFunction(() => test.send("status").done === 2);
  assert.equal(await page.locator("section").innerText(), "Change log");
  assert.equal(await page.locator("h1").innerText(), "訳：Getting started");
});

test("revisits reuse a bounded session cache and explicit clear removes translations only", async t => {
  const html = '<div class="comment-body">Cached message</div>';
  const first = await load(t, html);
  await first.waitForFunction(() => Object.keys(test.session).length === 1);
  const session = await first.evaluate(() => test.session);
  assert.match(Object.keys(session)[0], /^translation:[0-9a-f]{64}$/);
  assert.deepEqual(await first.evaluate(() => test.prefs), {});
  const second = await load(t, html, { prefs: { japanese: true }, engineError: true, session });
  await second.waitForFunction(() => test.badge === "✓");
  assert.equal(await second.locator(".comment-body").textContent(), "訳：Cached message");
  assert.deepEqual(await second.evaluate(() => test.calls), []);
  await second.evaluate(() => chrome.runtime.sendMessage({ type: "cache-clear" }));
  assert.deepEqual(await second.evaluate(() => test.session), {});
  assert.deepEqual(await second.evaluate(() => test.prefs), { japanese: true });

  const entries = Array.from({ length: 800 }, (_, i) => ["translation:" + i, { time: i, text: "過去" }]);
  const persistent = await load(t, html, { prefs: { cache: "local", ...Object.fromEntries(entries) } });
  await persistent.waitForFunction(() => !("translation:0" in test.prefs));
  assert.equal(await persistent.evaluate(() => Object.keys(test.prefs).length), 801);
  assert.deepEqual(await persistent.evaluate(() => test.session), {});
});

test("complete pause aborts work and ignores stale jobs, then resumes the previous view", async t => {
  const page = await load(t, '<div class="comment-body">Ready</div>', { prefs: { japanese: true } });
  await page.waitForFunction(() => test.badge === "✓");
  await page.evaluate(() => {
    test.translate = () => new Promise(resolve => { test.finish = resolve; });
    document.body.insertAdjacentHTML("beforeend", '<p class="comment-body">Slow job</p>');
  });
  await page.waitForFunction(() => test.calls.includes("Slow job"));
  assert.equal(await page.evaluate(() => test.badge), "…");
  await page.evaluate(() => {
    chrome.storage.local.set({ paused: true });
    test.finish("期限切れ");
    document.body.insertAdjacentHTML("beforeend", '<p class="comment-body">While stopped</p>');
  });
  await page.waitForTimeout(140);
  assert.equal(await page.evaluate(() => test.send("status").state), "paused");
  assert.equal(await page.evaluate(() => test.badge), "OFF");
  assert.deepEqual(await page.locator(".comment-body").allTextContents(), ["Ready", "Slow job", "While stopped"]);
  assert.deepEqual(await page.evaluate(() => test.calls), ["Ready", "Slow job"]);
  await page.evaluate(() => {
    test.translate = async text => "訳：" + text;
    chrome.storage.local.set({ paused: false });
  });
  await page.waitForFunction(() => test.send("status").done === 3);
  assert.equal(await page.locator(".comment-body").last().textContent(), "訳：While stopped");
});

test("excluded repo stays untouched across history changes and cache entries are scoped", async t => {
  const page = await load(t, '<div class="comment-body">Same text</div>', {
    prefs: { japanese: true, disabledRepos: ["fixture/repo"] },
  });
  assert.equal(await page.evaluate(() => test.send("status").state), "excluded");
  assert.equal(await page.evaluate(() => test.calls.length), 0);
  await page.evaluate(() => history.pushState({}, "", "/fixture/other/issues/7"));
  await page.waitForFunction(() => test.send("status").done === 1);
  assert.equal(await page.locator(".comment-body").textContent(), "訳：Same text");
  await page.evaluate(() => history.pushState({}, "", "/fixture/repo/issues/7"));
  await page.waitForFunction(() => test.send("status").state === "excluded");
  assert.equal(await page.locator(".comment-body").textContent(), "Same text");
  await page.evaluate(() => chrome.storage.local.set({ disabledRepos: [] }));
  await page.waitForFunction(() => test.send("status").done === 1);
  assert.deepEqual(await page.evaluate(() => test.calls), ["Same text", "Same text"]);
});

test("changing the source language selects the requested model and leaves Japanese text alone", async t => {
  const page = await load(t, `
    <div class="comment-body"><p>修复错误</p><p>오류 수정</p><p>問題を修正</p></div>
  `, { prefs: { japanese: true, source: "zh", cache: "off" } }, multilingual);
  await page.waitForFunction(() => test.badge === "✓");
  assert.deepEqual(await page.evaluate(() => test.pair), ["zh", "ja"]);
  await page.evaluate(() => chrome.storage.local.set({ source: "ko" }));
  await page.waitForFunction(() => test.send("status").done === 1);
  assert.deepEqual(await page.evaluate(() => test.pair), ["ko", "ja"]);
  assert.deepEqual(await page.evaluate(() => test.calls), ["修复错误", "오류 수정"]);
  assert.deepEqual(await page.locator("p").allTextContents(), ["修复错误", "訳：오류 수정", "問題を修正"]);
  assert.deepEqual(await page.evaluate(() => test.session), {});
});

test("popup wires repository exclusion, pause, display and translation options", async t => {
  const html = readFileSync(join(multilingual, manifest.action.default_popup), "utf8");
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  const page = await load(t, body + '<p itemprop="description">About this project</p>', {}, multilingual);
  await page.addScriptTag({ path: join(multilingual, "popup.js") });
  await page.waitForFunction(() => document.querySelector("#repo").textContent === "fixture/repo");
  await page.locator("#repo-enabled").click();
  await page.waitForFunction(() => test.send("status").state === "excluded");
  assert.deepEqual(await page.evaluate(() => test.prefs.disabledRepos), ["fixture/repo"]);
  await page.locator("#repo-enabled").click();
  await page.waitForFunction(() => test.send("status").done === 1);
  await page.locator("#bilingual").click();
  assert.equal(await page.locator("[data-ghjp-line]").count(), 1);
  await page.locator("#pause").click();
  assert.equal(await page.evaluate(() => test.send("status").state), "paused");
  await page.locator("#pause").click();
  await page.locator("[name=readme]").click();
  await page.locator("#settings").click();
  await page.locator("#source").selectOption("fr");
  await page.locator("#terms").fill("GitHub, Codex");
  await page.locator("#save-terms").click();
  await page.locator("#cache").selectOption("off");
  await page.locator("#clear-cache").click();
  await page.waitForFunction(() => document.querySelector("#cache-note").textContent.includes("消去しました"));
  await page.locator("#back").click();
  assert.deepEqual(await page.evaluate(() => [test.prefs.source, test.prefs.terms, test.prefs.cache, test.prefs.readme]),
    ["fr", "GitHub, Codex", "off", false]);
  assert.equal(await page.locator("#short-language").innerText(), "FR");
});
