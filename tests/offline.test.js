const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const browserWithModels = require("./worker-browser");

test("packaged service worker pretranslates a README without a native translation API", { timeout: 60000 }, async t => {
  const { page, close } = await browserWithModels(resolve(__dirname, "../extension"), `
    <main>
      <nav><a>Issues</a><a>Pull requests</a><a>Settings</a><button>New issue</button></nav>
      <article class="markdown-body entry-content" itemprop="text">
        <h2>How it works</h2>
        <p>Please fix this issue.</p>
        <p>in <code>git status</code> and <code>git add</code> and
        answered by <code>git</code></p>
      </article>
    </main>`);
  t.after(close);
  assert.equal(await page.evaluate(() => typeof Translator), "undefined");
  const before = await page.locator("main").innerHTML();
  await page.waitForFunction(() => test.badge === "✓");
  assert.equal(await page.locator("h2").innerText(), "How it works");
  await page.keyboard.press("Alt");
  assert.deepEqual(await page.locator("nav a").allTextContents(), ["Issues", "Pull requests", "設定"]);
  assert.equal(await page.locator("nav button").innerText(), "新規 issue");
  assert.match(await page.locator("h2").innerText(), /仕組み|しくみ/);
  assert.match(await page.locator("p").first().innerText(), /issue.*修正/);
  assert.deepEqual(await page.locator("code").allInnerTexts(), ["git status", "git add", "git"]);
  await page.keyboard.press("Alt");
  assert.equal(await page.locator("main").innerHTML(), before);
  assert.equal(await page.evaluate(() => test.calls.length), 7);
});

test("the packaged worker uses GitHub terminology on the Stars tab", async t => {
  const { page, close } = await browserWithModels(resolve(__dirname, "../extension"),
    '<input placeholder="Search stars"><button>Sort by: Recently starred</button><button>Starred</button>' +
    '<a href="/owner?tab=following">following</a><h2>Achievements</h2>');
  t.after(close);
  await page.waitForFunction(() => test.badge === "✓");
  await page.keyboard.press("Alt");
  assert.equal(await page.locator("input").getAttribute("placeholder"), "スターを検索");
  assert.deepEqual(await page.locator("button, a, h2").allTextContents(),
    ["最近スターを付けた順", "スター済み", "フォロー中", "実績"]);
});

test("the separate multilingual build loads all additional models", { timeout: 60000 }, async t => {
  const { page, close } = await browserWithModels(resolve(__dirname, "../dist/multilingual"), "<main></main>");
  t.after(close);
  for (const [code, sample] of Object.entries({
    zh: "请修复这个问题。", "zh-Hant": "請修復這個問題。", ko: "이 문제를 해결하십시오.",
    es: "Hola, mundo.", fr: "Merci beaucoup.", de: "Guten Morgen.", pt: "Muito obrigado!",
  })) {
    const result = await page.evaluate(([text, lang]) => test.translate(text, lang), [sample, code]);
    assert.match(result, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, code + " yielded " + result);
  }
});
