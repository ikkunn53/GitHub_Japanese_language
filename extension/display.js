// Each block keeps GitHub's original nodes and event handlers. Only bilingual
// mode adds a sibling line of plain text after the source in the block.
function createDisplay(toggleLanguage) {
  let mode = "original";
  let records = new Map();
  let rows = new Map();
  let hovered, contextBlock, peeking, toast;
  let altHeld = false;

  function rowAt(element) {
    for (let current = element; current; current = current.parentElement) {
      if (rows.has(current)) return rows.get(current);
    }
  }

  function readBlock(block, japanese) {
    const parts = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE || node.tagName === "BR") return NodeFilter.FILTER_ACCEPT;
        if (node.matches(blockSelector + ",pre,ul,ol,table,script,style,button,textarea,svg,[hidden],[aria-hidden=true],.sr-only,[data-ghjp-line]")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_SKIP;
      },
    });
    for (let node; (node = walker.nextNode());) {
      if (node.tagName === "BR") {
        parts.push("\n");
        continue;
      }
      const record = records.get(node);
      if (!record || record.displayed !== node.data) parts.push(node.data);
      else parts.push(japanese ? record.translation ?? record.original : record.original);
    }
    return parts.join("").trim();
  }

  function paint(row) {
    const { block, items } = row;
    const view = block === peeking || !block.isConnected ? "original" : mode;
    for (const record of items) {
      const { node, original, displayed } = record;
      // Do not overwrite updates made by GitHub between the scan and completion.
      if (node.data !== displayed) continue;
      const next = view === "japanese" ? record.translation ?? original : original;
      if (next !== displayed) node.data = next;
      record.displayed = next;
    }
    if (view !== "bilingual" || !items.some(item => item.translation)) {
      row.line?.remove();
      return;
    }
    const text = readBlock(block, true);
    if (!text || text === readBlock(block, false)) {
      row.line?.remove();
      return;
    }
    if (!row.line) {
      row.line = document.createElement("span");
      row.line.dataset.ghjpLine = "";
      row.line.lang = "ja";
      row.line.dir = "auto";
      row.line.translate = false;
      row.line.style.cssText = "display:block; margin:4px 0 6px; padding-inline-start:9px; border-inline-start:3px solid #319681; font-size:.94em; font-weight:400; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.65";
    }
    if (row.line.textContent !== text) row.line.textContent = text;
    if (row.line.parentElement !== block) block.append(row.line);
  }

  function show(nextMode) {
    mode = nextMode;
    altHeld = false;
    peeking = null;
    for (const row of rows.values()) paint(row);
  }

  function replace(next) {
    const nextRows = new Map();
    for (const record of next.values()) {
      const { block } = record;
      if (!nextRows.has(block)) nextRows.set(block, { block, items: [], line: rows.get(block)?.line });
      nextRows.get(block).items.push(record);
    }
    for (const [block, row] of rows) {
      if (!nextRows.has(block)) row.line?.remove();
    }
    for (const [node, record] of records) {
      if (!next.has(node) && node.data === record.displayed && node.data !== record.original) {
        node.data = record.original;
      }
    }
    rows = nextRows;
    records = next;
    if (!hovered?.isConnected) hovered = null;
    if (!rows.has(contextBlock)) contextBlock = null;
    if (!rows.has(peeking)) peeking = null;
    for (const row of rows.values()) paint(row);
  }

  function peek(block) {
    if (peeking === block) return;
    const previous = rows.get(peeking);
    peeking = block;
    if (previous) paint(previous);
    if (rows.has(block)) paint(rows.get(block));
  }

  function editing(target) {
    return target.isContentEditable || target.closest?.("textarea,input,select,[role=textbox]");
  }

  document.addEventListener("pointerover", event => {
    hovered = event.target;
    if (altHeld) peek(rowAt(hovered)?.block);
  }, true);
  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget) {
      hovered = null;
      peek(null);
    }
  }, true);
  document.addEventListener("keydown", event => {
    if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey ||
        event.shiftKey || editing(event.target)) return;
    if (event.altKey && event.code === "KeyJ") {
      event.preventDefault();
      altHeld = false;
      peek(null);
      toggleLanguage();
    } else if (event.key === "Alt" && mode !== "original") {
      altHeld = true;
      peek(rowAt(hovered)?.block);
    }
  }, true);
  function endPeek() {
    altHeld = false;
    peek(null);
  }
  document.addEventListener("keyup", event => {
    if (event.key === "Alt") endPeek();
  }, true);
  window.addEventListener("blur", endPeek);
  document.addEventListener("contextmenu", event => {
    contextBlock = editing(event.target) ? null : rowAt(event.target)?.block;
  }, true);

  function feedback(text) {
    toast?.remove();
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    box.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483646;background:#192b2a;color:white;padding:10px 15px;border-radius:9px;font:14px system-ui;pointer-events:none";
    box.textContent = text;
    document.body.append(box);
    toast = box;
    setTimeout(() => box.remove(), 2200);
  }

  return {
    replace, show,
    record: node => records.get(node),
    update(group) {
      const affected = new Set(group.records.map(record => record.block));
      for (const block of affected) {
        if (rows.has(block)) paint(rows.get(block));
      }
    },
    async copy() {
      const block = contextBlock;
      contextBlock = null;
      if (!rows.has(block) || !block.isConnected) return feedback("翻訳対象の文章を右クリックしてください");
      try {
        await navigator.clipboard.writeText(readBlock(block, false));
        feedback("原文をコピーしました");
      } catch {
        feedback("原文をコピーできませんでした");
      }
    },
  };
}
