// Chrome can require a gesture in the GitHub document for the first language
// pack download. Keep that step separate from the display controls.
function createSetupNotice(onPrepare) {
  let host, detail, button;
  let dismissed = false;

  function mount() {
    host = document.createElement("aside");
    host.setAttribute("aria-label", "GitHub 部分翻訳");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147483646;
        width: min(318px, calc(100vw - 36px)); color-scheme: light dark;
        font: 13px/1.65 system-ui, sans-serif; color: light-dark(#172822, #ebf4f0);
      }
      section {
        background: light-dark(white, #1f2928); border: 1px solid light-dark(#d7e1dd, #455652);
        border-radius: 14px; padding: 16px 18px; box-shadow: 0 6px 32px #0d212229;
      }
      strong { font-size: 15px; }
      p { margin: 6px 0 12px; color: light-dark(#50605c, #c1cfca); }
      button { font: inherit; font-weight: 600; border: 0; border-radius: 8px; cursor: pointer; }
      .prepare { background: #096c59; color: white; padding: 6px 14px; }
      .prepare:hover { background: #045749; }
      .prepare:disabled { opacity: .8; cursor: wait; }
      .close { float: right; background: transparent; color: inherit; font-size: 20px; line-height: 1; }
      .close:hover { background: #80918e33; }
    `;
    const box = document.createElement("section");
    box.lang = "ja";
    const title = document.createElement("strong");
    title.textContent = "GitHub 部分翻訳";
    detail = document.createElement("p");
    detail.setAttribute("role", "status");
    button = document.createElement("button");
    button.className = "prepare";
    button.addEventListener("click", onPrepare);
    const close = document.createElement("button");
    close.className = "close";
    close.setAttribute("aria-label", "閉じる");
    close.textContent = "×";
    close.onclick = () => {
      dismissed = true;
      host.remove();
    };
    box.append(close, title, detail, button);
    shadow.append(style, box);
    document.body.append(host);
  }

  return function update(state, progress, reopen = false) {
    if (reopen) dismissed = false;
    if (dismissed || !["setup", "loading", "error"].includes(state)) {
      host?.remove();
      return;
    }
    if (!host?.isConnected) mount();
    button.disabled = state === "loading";
    if (state === "loading") {
      detail.textContent = "Chrome が翻訳モデルを準備しています。このタブを開いたままお待ちください。";
      button.textContent = progress ? `準備中… ${progress}%` : "準備中…";
    } else if (state === "error") {
      detail.textContent = "翻訳モデルを準備できませんでした。通信環境と Chrome の設定をご確認ください。";
      button.textContent = "再試行";
    } else {
      detail.textContent = "初回のみ Chrome の翻訳モデルを準備します。準備後は右クリックで日本語に切り替えられます。";
      button.textContent = "翻訳モデルを準備";
    }
  };
}
