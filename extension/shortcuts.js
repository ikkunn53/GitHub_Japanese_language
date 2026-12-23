function editing(target) {
  return target?.isContentEditable || target?.closest?.("textarea,input,select,[role=textbox],[role=searchbox]");
}

// Match either side of a modifier. AltGr and combinations belong to the OS,
// browser or page, even when the first key alone is assigned to this extension.
function singleKey(event) {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState("AltGraph") ||
      event.metaKey || (event.ctrlKey && event.key !== "Control") ||
      (event.altKey && event.key !== "Alt") || (event.shiftKey && event.key !== "Shift")) return;
  if (["Alt", "Control", "Shift"].includes(event.key)) return event.key;
  return event.code;
}

function createShortcuts(enabled, toggle, preview) {
  let keys = shortcutDefaults;
  let press;

  function cancel() {
    if (!press) return;
    clearTimeout(press.timer);
    const held = press.held;
    press = null;
    if (held) preview(false);
  }

  function consume(event) {
    event.preventDefault();
    // Avoid also firing GitHub's single-letter shortcuts. Let other listeners
    // see modifiers so the page can still handle combinations and clicks.
    if (/^(Key|Digit|F\d)/.test(event.code)) event.stopPropagation();
  }

  window.addEventListener("keydown", event => {
    if (event.repeat) {
      if (press && event.code === press.code) consume(event);
      return;
    }
    if (press) return cancel();
    if (!enabled() || event.defaultPrevented || editing(event.composedPath()[0])) return;
    const key = singleKey(event);
    if (!key || (key !== keys.tapKey && key !== keys.holdKey)) return;
    consume(event);
    press = { code: event.code, key, start: event.timeStamp, held: false };
    if (key === keys.holdKey) {
      press.timer = setTimeout(() => {
        press.held = true;
        preview(true);
      }, keys.holdDelay);
    }
  }, true);

  window.addEventListener("keyup", event => {
    if (!press) return;
    if (event.code !== press.code || singleKey(event) !== press.key ||
        editing(event.composedPath()[0]) || !enabled()) return cancel();
    consume(event);
    // A delayed timer must never turn a long press into a tap.
    const tap = press.key === keys.tapKey && !press.held && event.timeStamp - press.start < keys.holdDelay;
    cancel();
    if (tap) toggle();
  }, true);

  window.addEventListener("blur", cancel);
  window.addEventListener("pagehide", cancel);
  document.addEventListener("visibilitychange", cancel);
  document.addEventListener("compositionstart", cancel, true);
  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("focusin", event => {
    if (editing(event.composedPath()[0])) cancel();
  }, true);

  return {
    cancel,
    configure(settings) {
      cancel();
      keys = settings;
    },
    get holding() { return Boolean(press?.held); },
  };
}
