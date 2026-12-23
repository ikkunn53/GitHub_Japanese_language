const $ = (selector) => document.querySelector(selector);
let tabId;
let lastStatus;

let prefs;
let currentRepo;

function selectDisplay() {
  const mode = displayMode(prefs);
  for (const button of document.querySelectorAll(".display button")) {
    button.setAttribute("aria-pressed", String(mode === button.id));
  }
  $("#pause").textContent = prefs.paused ? "翻訳を再開" : "完全停止";
  $("#pause").setAttribute("aria-pressed", String(prefs.paused));
  $("#short-language").textContent = prefs.source.split("-")[0].toUpperCase();
}

function show(title, hint, kind = "normal", count = "", fraction, action = "") {
  $(".status").dataset.kind = kind;
  $("#state").textContent = title;
  $("#hint").textContent = hint;
  $("#count").textContent = count;
  $("progress").hidden = fraction === undefined;
  if (fraction !== undefined) $("progress").value = fraction;
  $("#action").textContent = action;
  $("#action").hidden = !action;
}

function showStatus({ state, total, done, failed, repo, disabled, readmeDisabled }) {
  currentRepo = repo;
  $("#repo-row").hidden = !repo;
  $("#repo").textContent = repo || "";
  $("#repo").title = repo || "";
  $("#repo-enabled").checked = !disabled;
  for (const button of document.querySelectorAll(".display button")) {
    button.disabled = state === "paused" || disabled;
  }
  if (state === "paused") {
    show("翻訳を完全停止中", "全タブで先読みも停止しています。下の「翻訳を再開」で戻せます。", "neutral");
  } else if (state === "excluded") {
    show("このリポジトリでは無効です", "このページでは原文を表示し、先読みも行いません。", "neutral");
  } else if (state === "error") {
    show("翻訳を起動できませんでした", "ZIP の中身をすべて展開し、拡張機能と GitHub のタブを再読み込みしてください。起動には WebAssembly が必要です。", "warning", "", undefined, "再試行");
  } else if (!total && readmeDisabled) {
    show("README の翻訳はオフです", "下の「README」をオンにすると、本文を先読みします。", "neutral");
  } else if (!total) {
    show("翻訳対象がありません", "翻訳する範囲と翻訳元の言語を確認してください。", "neutral");
  } else if (done + failed < total) {
    show("日本語を準備中…", "原文の表示中も翻訳が進みます。", "normal", `${done} / ${total}`, done / total);
  } else if (failed) {
    show("一部を翻訳できませんでした", "翻訳できなかった箇所は原文を表示しています。", "warning", `${done} / ${total}`, undefined, "再試行");
  } else {
    show("切り替え準備完了", readmeDisabled ? "README の翻訳はオフです。" : "右クリックでも原文と日本語を切り替えられます。", "normal", `${done} / ${total}`);
  }
}

async function refresh() {
  try {
    const status = await chrome.tabs.sendMessage(tabId, { type: "status" });
    setTimeout(refresh, 500);
    // Avoid re-announcing an unchanged status to screen readers.
    const key = JSON.stringify(status);
    if (key === lastStatus) return;
    lastStatus = key;
    showStatus(status);
    $("#action").onclick = () => chrome.tabs.sendMessage(tabId, { type: "retry" });
  } catch {
    show("GitHub で使えます", "github.com を開いてください。インストール前から開いていたタブは再読み込みしてください。", "neutral");
  }
}

function openSettings(open) {
  $("#home").hidden = open;
  $("#preferences").hidden = !open;
  $("#settings").hidden = open;
  $("#back").hidden = !open;
  $("h1").textContent = open ? "翻訳設定" : "GitHub 部分翻訳";
}

function showShortcuts() {
  for (const [id, key] of [["tap", prefs.tapKey], ["hold", prefs.holdKey]]) {
    const select = $("#" + id + "-key");
    select.value = key;
    $("#" + id + "-label").textContent = select.selectedOptions[0]?.textContent ?? "オフ";
  }
  $("#hold-delay").value = prefs.holdDelay;
}

function initShortcuts() {
  const groups = [
    ["修飾キー", [["Alt", "Alt"], ["Control", "Ctrl"], ["Shift", "Shift"]]],
    ["英字", Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", letter => ["Key" + letter, letter])],
    ["数字", Array.from("0123456789", digit => ["Digit" + digit, digit])],
    ["ファンクションキー", Array.from({ length: 12 }, (_, i) => ["F" + (i + 1), "F" + (i + 1)])],
  ];
  for (const [selector, setting] of [["#tap-key", "tapKey"], ["#hold-key", "holdKey"]]) {
    const select = $(selector);
    select.add(new Option("オフ", "off"));
    for (const [name, keys] of groups) {
      const group = document.createElement("optgroup");
      group.label = name;
      for (const [value, label] of keys) group.append(new Option(label, value));
      select.append(group);
    }
    select.onchange = () => chrome.storage.local.set({ [setting]: select.value });
  }
  $("#hold-delay").onchange = event => chrome.storage.local.set({ holdDelay: Number(event.target.value) });
  $("#reset-keys").onclick = () => chrome.storage.local.set(shortcutDefaults);
  $("#edit-keys").onclick = () => {
    openSettings(true);
    $("#tap-key").focus();
  };
  showShortcuts();
}

async function clearCache() {
  const ok = await chrome.runtime.sendMessage({ type: "cache-clear" }).catch(() => false);
  $("#cache-note").textContent = ok ? "保存済みの訳文を消去しました。" : "キャッシュを消去できませんでした。";
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab.id;
  prefs = await chrome.storage.local.get(defaults);
  if (!Object.hasOwn(languages, prefs.source)) prefs.source = "en";
  selectDisplay();
  initShortcuts();
  for (const input of document.querySelectorAll("input[name]")) {
    input.checked = prefs[input.name];
    input.onchange = () => chrome.storage.local.set({ [input.name]: input.checked });
  }
  for (const button of document.querySelectorAll(".display button")) {
    button.onclick = () => {
      const values = { japanese: button.id !== "original" };
      if (prefs.bilingual !== (button.id === "bilingual")) values.bilingual = button.id === "bilingual";
      chrome.storage.local.set(values);
    };
  }
  $("#pause").onclick = () => chrome.storage.local.set({ paused: !prefs.paused });
  $("#repo-enabled").onchange = event => {
    if (!currentRepo) return;
    const repos = new Set(prefs.disabledRepos);
    if (event.target.checked) repos.delete(currentRepo);
    else repos.add(currentRepo);
    chrome.storage.local.set({ disabledRepos: [...repos] });
  };

  $("#settings").onclick = $("#more").onclick = () => openSettings(true);
  $("#back").onclick = () => openSettings(false);
  for (const [code, label] of Object.entries(languages)) {
    $("#source").add(new Option(label, code));
  }
  $("#source").value = prefs.source;
  $("#source").disabled = Object.keys(languages).length === 1;
  $("#source").onchange = event => chrome.storage.local.set({ source: event.target.value });
  $("#terms").value = prefs.terms;
  $("#terms").oninput = () => { $("#save-terms").textContent = "保存"; };
  $("#save-terms").onclick = async () => {
    await chrome.storage.local.set({ terms: $("#terms").value.trim() });
    $("#save-terms").textContent = "保存済み";
  };

  $("#cache").value = prefs.cache;
  $("#cache").onchange = async event => {
    await chrome.storage.local.set({ cache: event.target.value });
    await clearCache();
  };
  $("#clear-cache").onclick = clearCache;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(changes)) {
      if (Object.hasOwn(defaults, key)) prefs[key] = changes[key].newValue ?? defaults[key];
    }
    if (Object.keys(changes).some(key => Object.hasOwn(shortcutDefaults, key))) showShortcuts();
    selectDisplay();
  });
  refresh();
}

init();
