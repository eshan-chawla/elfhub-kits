// Reads one Notion page by link or id and returns its content as simple Markdown.
const rawPage = String(kit.inputs.page === undefined ? "" : kit.inputs.page).trim();
if (!rawPage) throw new Error("Give a Notion page link or 32-character id.");

function formatUuid(id) {
  return id.slice(0, 8) + "-" + id.slice(8, 12) + "-" + id.slice(12, 16) + "-" + id.slice(16, 20) + "-" + id.slice(20);
}

function parseTarget(value) {
  let id = "";
  const params = new URLSearchParams();
  if (/^https?:\/\//i.test(value)) {
    let url;
    try {
      url = new URL(value);
    } catch (error) {
      throw new Error("That isn't a valid Notion page link.");
    }
    const uuidMatch = url.pathname.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    const hexMatch = url.pathname.match(/(?:^|[-/])([0-9a-f]{32})(?:$|[/?#])/i) || url.pathname.match(/([0-9a-f]{32})/i);
    if (uuidMatch) id = uuidMatch[1].replace(/-/g, "").toLowerCase();
    else if (hexMatch) id = hexMatch[1].toLowerCase();
    for (const key of ["v", "pvs"]) {
      if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key));
    }
  } else {
    const uuidMatch = value.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    const hexMatch = value.match(/(?:^|[-/])([0-9a-f]{32})(?:$|[/?#])/i) || value.match(/([0-9a-f]{32})/i);
    if (uuidMatch) id = uuidMatch[1].replace(/-/g, "").toLowerCase();
    else if (hexMatch) id = hexMatch[1].toLowerCase();
    const queryIndex = value.indexOf("?");
    if (queryIndex >= 0) {
      const query = new URLSearchParams(value.slice(queryIndex + 1));
      for (const key of ["v", "pvs"]) {
        if (query.has(key)) params.set(key, query.get(key));
      }
    }
  }
  if (!/^[0-9a-f]{32}$/.test(id)) {
    throw new Error("That isn't a Notion page link or 32-character id.");
  }
  const query = params.toString();
  return { id, uuid: formatUuid(id), path: "/p/" + id + (query ? "?" + query : "") };
}

const target = parseTarget(rawPage);

function isVisible(element) {
  if (!element) return false;
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.display !== "none";
}

function mainElement() {
  return document.querySelector("main.notion-frame") || document.querySelector("main");
}

history.pushState({}, "", target.path);
window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));

let main = null;
let titleBlock = null;
const navDeadline = Date.now() + 25000;
while (Date.now() < navDeadline) {
  main = mainElement();
  if (main) {
    titleBlock = main.querySelector('[data-block-id="' + target.uuid + '"]');
    if (titleBlock) break;
  }
  await kit.sleep(150);
}
if (!main || !titleBlock) {
  throw new Error("The page didn't open: check the link or id, and that you're signed in to Notion.");
}

let titleElement = null;
const titleDeadline = Date.now() + 12000;
while (Date.now() < titleDeadline) {
  titleElement = main.querySelector("h1");
  if (titleElement) break;
  await kit.sleep(150);
}
if (!titleElement) throw new Error("The page's title didn't appear: the page may still be loading or signed out.");

function findLastEdited() {
  const candidates = Array.from(document.querySelectorAll("main *, .notion-topbar *, header *"));
  for (const element of candidates) {
    if (element.closest("nav.notion-sidebar-container")) continue;
    if (!isVisible(element)) continue;
    const text = (element.innerText || "").trim();
    if (!/^Edited\b/i.test(text)) continue;
    const childHasEdited = Array.from(element.children).some((child) => /^Edited\b/i.test((child.innerText || "").trim()));
    if (childHasEdited) continue;
    return text.replace(/^Edited\s*/i, "").trim();
  }
  return "";
}

function absoluteLink(href) {
  if (!href) return "";
  try {
    const url = new URL(href, location.origin);
    // Notion writes the same page link in more than one way: keep one short form, so the content reads the same each time.
    const id = url.hostname === location.hostname && !url.hash ? url.pathname.match(/(?:^|[-/])([0-9a-f]{32})$/i) : null;
    if (id) return url.origin + "/p/" + id[1] + (url.searchParams.has("v") ? "?v=" + url.searchParams.get("v") : "");
    return url.href;
  } catch (error) {
    return "";
  }
}

function rawTextFromLeaf(leaf) {
  if (!leaf) return "";
  const text = leaf.innerText !== undefined ? leaf.innerText : leaf.textContent || "";
  return text.replace(/\u00a0/g, " ").replace(/\r\n/g, "\n");
}

function inlineTextFromNode(node) {
  if (!node) return "";
  if (node.nodeType === 3) return node.textContent || "";
  if (node.nodeType !== 1) return "";
  const element = node;
  const tag = element.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "img") return element.getAttribute("alt") || "";
  const inner = Array.from(element.childNodes).map(inlineTextFromNode).join("");
  if (tag === "a" && element.getAttribute("href")) {
    const label = inner.trim() || element.getAttribute("href");
    return "[" + label + "](" + absoluteLink(element.getAttribute("href")) + ")";
  }
  if (element.className && String(element.className).includes("notion-inline-code-container")) {
    const code = inner.replace(/\n/g, " ").trim();
    return code ? "`" + code + "`" : "";
  }
  if (tag === "strong" || tag === "b") return inner ? "**" + inner + "**" : "";
  if (tag === "em" || tag === "i") return inner ? "*" + inner + "*" : "";
  if (tag === "s" || tag === "del") return inner ? "~~" + inner + "~~" : "";
  return inner;
}

function collapseSpace(text) {
  return String(text || "").replace(/[ \t\f\v]+/g, " ").replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
}

function ownLeaves(element) {
  return Array.from(element.querySelectorAll("[data-content-editable-leaf]")).filter((leaf) => leaf.closest("[data-block-id]") === element);
}

function inlineText(element) {
  const leaves = ownLeaves(element).filter((leaf) => !leaf.closest(".notion-record-icon"));
  if (!leaves.length) return collapseSpace(element.innerText || "");
  return collapseSpace(leaves.map((leaf) => Array.from(leaf.childNodes).map(inlineTextFromNode).join("")).join(" "));
}

function ownToggleButton(element) {
  for (const button of Array.from(element.querySelectorAll('[role="button"][aria-expanded]'))) {
    if (button.closest("[data-block-id]") !== element) continue;
    const label = (button.getAttribute("aria-label") || "").trim();
    if (button.closest(".notion-list-item-box-left") || /^(open|close|expand|collapse)$/i.test(label)) return button;
  }
  return null;
}

function blockTypeOf(element) {
  const classes = (element.getAttribute("class") || "").split(/\s+/).filter(Boolean);
  const blockClasses = classes.filter((token) => token.startsWith("notion-") && token.endsWith("-block") && token.length > 13);
  if (!blockClasses.length) return "unknown";
  const preferred = blockClasses.find((token) => token !== "notion-page-block") || blockClasses[0];
  if (blockClasses.includes("notion-page-block") && blockClasses.includes("notion-collection-item")) return "page-block";
  return preferred.slice(7, -6);
}

function cellMarkdown(cell) {
  const leaves = ownLeaves(cell);
  if (leaves.length) {
    return leaves.map((leaf) => Array.from(leaf.childNodes).map(inlineTextFromNode).join("")).join(" ").replace(/\s+/g, " ").trim();
  }
  return collapseSpace(cell.innerText || "");
}

function extractTable(element) {
  const rows = Array.from(element.querySelectorAll("tr")).map((row) =>
    Array.from(row.querySelectorAll("td, th")).map((cell) => cellMarkdown(cell))
  );
  const firstRow = element.querySelector("tr");
  const hasHeaderRow = Boolean(firstRow && firstRow.querySelector("th"));
  return { rows, hasHeaderRow };
}

function extractDatabaseLink(element, isPageBlock) {
  const selectedTab = element.querySelector('[role="tab"][aria-selected="true"], [role="tab"]');
  const tablist = element.querySelector('[role="tablist"]');
  let title = selectedTab ? kit.text(selectedTab) : tablist ? kit.text(tablist) : "";
  const anchors = Array.from(element.querySelectorAll("a[href]"));
  const viewAnchor =
    anchors.find((anchor) => /[?&]v=/.test(anchor.getAttribute("href") || "")) ||
    anchors.find((anchor) => /\/p\//.test(anchor.getAttribute("href") || ""));
  let link = viewAnchor ? absoluteLink(viewAnchor.getAttribute("href")) : "";
  if (!link && isPageBlock) link = location.href;
  return { title, link };
}

function extractBlock(element, id, parentId, isTitle) {
  const type = blockTypeOf(element);
  const button = ownToggleButton(element);
  const block = {
    id,
    type,
    parentId: parentId || null,
    isTitle: Boolean(isTitle || element.querySelector("h1")),
    text: "",
    link: "",
    checked: false,
    isToggle: Boolean(button),
    expanded: button ? button.getAttribute("aria-expanded") === "true" : null,
    icon: "",
    rows: null,
    hasHeaderRow: false,
    links: [],
  };

  if (type === "table") {
    const table = extractTable(element);
    block.rows = table.rows;
    block.hasHeaderRow = table.hasHeaderRow;
    return block;
  }
  if (type === "code") {
    const leaves = ownLeaves(element);
    block.text = leaves.length ? rawTextFromLeaf(leaves[0]).replace(/\s+$/, "") : rawTextFromLeaf(element);
    return block;
  }
  if (type === "to_do") {
    const checkbox = element.querySelector('input[type="checkbox"]');
    block.checked = Boolean(checkbox && checkbox.checked);
    block.text = inlineText(element);
    return block;
  }
  if (type === "callout") {
    const iconElement = element.querySelector(".notion-record-icon");
    if (iconElement) block.icon = kit.text(iconElement);
    block.text = inlineText(element);
    return block;
  }
  if (type === "table_of_contents") {
    block.links = Array.from(element.querySelectorAll("a[href]")).map((anchor) => ({
      text: kit.text(anchor),
      link: absoluteLink(anchor.getAttribute("href")),
    }));
    return block;
  }
  if (type === "page_block" || type === "page") {
    const anchor = element.querySelector("a[href]");
    if (anchor) {
      block.link = absoluteLink(anchor.getAttribute("href"));
      block.text = kit.text(anchor) || inlineText(element);
    } else {
      block.text = inlineText(element);
    }
    return block;
  }
  if (type === "collection_view_page" || type === "collection_view") {
    const info = extractDatabaseLink(element, type === "collection_view_page");
    block.text = info.title;
    block.link = info.link;
    return block;
  }
  block.text = inlineText(element);
  const anchor = element.querySelector("a[href]");
  if (anchor) block.link = absoluteLink(anchor.getAttribute("href"));
  return block;
}

function refreshBlock(element, block) {
  const fresh = extractBlock(element, block.id, block.parentId, block.isTitle);
  block.text = fresh.text;
  block.link = fresh.link;
  block.checked = fresh.checked;
  block.isToggle = fresh.isToggle;
  block.expanded = fresh.expanded;
  block.icon = fresh.icon;
  block.rows = fresh.rows;
  block.hasHeaderRow = fresh.hasHeaderRow;
  block.links = fresh.links;
}

// A page's properties and its comments sit above the content, in areas of their own.
function inPageHeader(element) {
  if (element.closest(".notion-page-view-discussion")) return true;
  return Boolean(element.closest('[role="table"]') && !element.closest(".notion-page-content"));
}

function readProperties() {
  const properties = [];
  for (const row of Array.from(main.querySelectorAll('[role="table"] [role="row"]'))) {
    if (row.closest(".notion-page-content") || row.closest(".notion-collection-view-body")) continue;
    // The row's own children are the name, then the value; the name has a "cell" inside it too.
    const parts = Array.from(row.children).filter((child) => kit.text(child) || child.querySelector("input, img, svg"));
    const label = parts[0];
    const cell = parts.length > 1 ? parts[parts.length - 1] : null;
    const name = label ? kit.text(label) : "";
    if (!cell || !name) continue;
    const checkbox = cell.querySelector('input[type="checkbox"]');
    const shown = collapseSpace(cell.innerText || "");
    properties.push({ name, value: checkbox ? (checkbox.checked ? "checked" : "unchecked") : /^Empty$/.test(shown) ? "" : shown });
  }
  return properties;
}

function readComments() {
  const comments = [];
  for (const element of Array.from(main.querySelectorAll(".notion-page-view-discussion [data-block-id]"))) {
    if (element.querySelector("[data-block-id]")) continue;
    const text = Array.from(element.querySelectorAll("[data-content-editable-leaf]"))
      .map((leaf) => collapseSpace(leaf.innerText || "")).filter(Boolean).join("\n");
    if (!text) continue;
    const whole = collapseSpace(element.innerText || "");
    const at = whole.indexOf(collapseSpace(text));
    comments.push({ by: at > 0 ? whole.slice(0, at).trim() : "", text });
  }
  return comments;
}

function collectCurrentBlocks(root) {
  const all = Array.from(root.querySelectorAll("[data-block-id]")).filter((element) => !element.closest(".notion-collection-view-body")
    && !inPageHeader(element)
    // The page's own id is repeated on its title, its comment box and an empty page's placeholder: not content.
    && (element === titleBlock || element.getAttribute("data-block-id") !== target.uuid));
  const outer = [];
  for (const element of all) {
    const id = element.getAttribute("data-block-id");
    if (!id) continue;
    const classes = element.getAttribute("class") || "";
    const tokens = classes.split(/\s+/).filter(Boolean);
    if (!tokens.includes("notion-selectable")) continue;
    if (!tokens.some((token) => token.startsWith("notion-") && token.endsWith("-block") && token.length > 13)) continue;
    let ancestor = element.parentElement ? element.parentElement.closest("[data-block-id]") : null;
    let nestedSameId = false;
    while (ancestor) {
      if (ancestor.getAttribute("data-block-id") === id) {
        nestedSameId = true;
        break;
      }
      ancestor = ancestor.parentElement ? ancestor.parentElement.closest("[data-block-id]") : null;
    }
    if (!nestedSameId) outer.push(element);
  }
  return outer;
}

function mergeOrder(list, snapshotIds) {
  for (const id of snapshotIds) {
    if (list.includes(id)) continue;
    const index = snapshotIds.indexOf(id);
    let insertAt = -1;
    for (let before = index - 1; before >= 0; before -= 1) {
      const position = list.indexOf(snapshotIds[before]);
      if (position >= 0) {
        insertAt = position + 1;
        break;
      }
    }
    if (insertAt < 0) {
      for (let after = index + 1; after < snapshotIds.length; after += 1) {
        const position = list.indexOf(snapshotIds[after]);
        if (position >= 0) {
          insertAt = position;
          break;
        }
      }
    }
    if (insertAt < 0) insertAt = list.length;
    list.splice(insertAt, 0, id);
  }
}

function findPageScroller(root, anchor) {
  let element = anchor ? anchor.parentElement : null;
  while (element && element !== root && element !== document.body) {
    const style = window.getComputedStyle(element);
    if (element.scrollHeight > element.clientHeight + 10 && element.clientHeight > 120 && /(auto|scroll)/.test(style.overflowY)) {
      return element;
    }
    element = element.parentElement;
  }
  const candidates = Array.from(root.querySelectorAll("*")).filter((candidate) => {
    if (candidate.closest(".notion-collection-view-body")) return false;
    if (candidate.scrollHeight <= candidate.clientHeight + 10) return false;
    if (candidate.clientHeight <= 120) return false;
    if (anchor && !candidate.contains(anchor)) return false;
    const style = window.getComputedStyle(candidate);
    return /(auto|scroll)/.test(style.overflowY);
  });
  candidates.sort((a, b) => b.clientHeight - a.clientHeight);
  return candidates[0] || null;
}

const ROOT = "__root__";
const blocks = new Map();
const children = new Map();
const attemptedToggleIds = new Set();

async function openClosedToggles() {
  for (let pass = 0; pass < 6; pass += 1) {
    const buttons = Array.from(main.querySelectorAll('[role="button"][aria-expanded="false"]')).filter((button) => {
      const owner = button.closest("[data-block-id]");
      if (!owner || owner.closest(".notion-collection-view-body")) return false;
      const id = owner.getAttribute("data-block-id");
      if (!id || attemptedToggleIds.has(id)) return false;
      const label = (button.getAttribute("aria-label") || "").trim();
      return /^(open|close|expand|collapse)$/i.test(label) || Boolean(button.closest(".notion-list-item-box-left"));
    });
    if (!buttons.length) return;
    for (const button of buttons) {
      const owner = button.closest("[data-block-id]");
      const id = owner ? owner.getAttribute("data-block-id") : "";
      if (!id || attemptedToggleIds.has(id)) continue;
      attemptedToggleIds.add(id);
      try {
        button.click();
      } catch (error) {
        // Leave it closed; the result note will say if content was hidden.
      }
    }
    await kit.sleep(300);
  }
}

function takeSnapshot() {
  const current = collectCurrentBlocks(main);
  const idCounts = new Map();
  for (const element of current) {
    const id = element.getAttribute("data-block-id");
    if (!id) continue;
    idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  const idOrdinals = new Map();
  const keyOfElement = new Map();
  for (const element of current) {
    const id = element.getAttribute("data-block-id");
    if (!id) continue;
    let key = id;
    if ((idCounts.get(id) || 0) > 1) {
      const ordinal = idOrdinals.get(id) || 0;
      idOrdinals.set(id, ordinal + 1);
      key = id + "|" + ordinal;
    }
    keyOfElement.set(element, key);
  }
  const currentKeys = current.map((element) => keyOfElement.get(element)).filter(Boolean);
  const parentOf = new Map();
  for (const element of current) {
    const key = keyOfElement.get(element);
    if (!key) continue;
    let parentKey = null;
    let parentElement = element.parentElement ? element.parentElement.closest("[data-block-id]") : null;
    while (parentElement) {
      if (keyOfElement.has(parentElement)) {
        parentKey = keyOfElement.get(parentElement);
        break;
      }
      parentElement = parentElement.parentElement ? parentElement.parentElement.closest("[data-block-id]") : null;
    }
    if (parentKey === key) parentKey = null;
    parentOf.set(key, parentKey);
  }
  const byParent = new Map();
  for (const key of currentKeys) {
    const parentKey = parentOf.get(key) || ROOT;
    if (!byParent.has(parentKey)) byParent.set(parentKey, []);
    byParent.get(parentKey).push(key);
  }
  for (const [parentKey, ids] of byParent) {
    const list = children.get(parentKey) || [];
    mergeOrder(list, ids);
    children.set(parentKey, list);
  }
  for (const element of current) {
    const key = keyOfElement.get(element);
    if (!key) continue;
    if (!blocks.has(key)) {
      blocks.set(key, extractBlock(element, key, parentOf.get(key), element === titleBlock));
    } else {
      refreshBlock(element, blocks.get(key));
    }
  }
}

function textHash(text) {
  let hash = 0;
  const value = String(text || "");
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) | 0;
  return hash;
}

function snapshotSignature() {
  const parts = [];
  for (const block of blocks.values()) {
    const rowSignature = block.rows ? block.rows.map((row) => row.join("\u0002")).join("\u0003") : "";
    const linkSignature = block.links ? block.links.map((link) => link.link).join("\u0003") : "";
    parts.push(
      [
        block.id,
        block.type,
        textHash(block.text),
        String((block.text || "").length),
        block.checked ? "1" : "0",
        block.expanded ? "1" : "0",
        textHash(rowSignature),
        String(block.rows ? block.rows.length : 0),
        textHash(linkSignature),
        String(block.links ? block.links.length : 0),
      ].join(":")
    );
  }
  return parts.join("|");
}

await kit.sleep(250);
// Read before scrolling: Notion drops what's far from the screen. Two reads a moment apart have to agree.
let properties = readProperties();
let comments = readComments();
for (let tries = 0; tries < 8; tries += 1) {
  await kit.sleep(500);
  const before = JSON.stringify([properties, comments]);
  properties = readProperties();
  comments = readComments();
  if (JSON.stringify([properties, comments]) === before) break;
}
let complete = false;
let quietRounds = 0;
let steps = 0;
let scroller = findPageScroller(main, titleBlock);
if (scroller) scroller.scrollTop = 0;

while (kit.timeLeft() > 4500 && steps < 500) {
  await openClosedToggles();
  takeSnapshot();
  scroller = findPageScroller(main, titleBlock);
  if (scroller) {
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
    if (atBottom) {
      const beforeSignature = snapshotSignature();
      await kit.sleep(700);
      await openClosedToggles();
      takeSnapshot();
      if (snapshotSignature() === beforeSignature) quietRounds += 1;
      else quietRounds = 0;
      if (quietRounds >= 3) {
        complete = true;
        break;
      }
    } else {
      scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.max(180, scroller.clientHeight * 0.45));
      await kit.sleep(350);
      quietRounds = 0;
    }
  } else {
    const beforeSignature = snapshotSignature();
    await kit.sleep(700);
    await openClosedToggles();
    takeSnapshot();
    if (snapshotSignature() === beforeSignature) quietRounds += 1;
    else quietRounds = 0;
    if (quietRounds >= 3) {
      complete = true;
      break;
    }
  }
  steps += 1;
}
takeSnapshot();

function prefixLines(text, prefix) {
  return String(text)
    .split("\n")
    .map((line) => (line ? prefix + line : line))
    .join("\n");
}

function escapeCell(text) {
  return String(text || "").replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
}

function renderTable(block, prefix) {
  const rows = block.rows || [];
  if (!rows.length) return prefix + "[empty table]";
  const width = Math.max(...rows.map((row) => row.length), 1);
  const normalized = rows.map((row) => {
    const copy = row.slice();
    while (copy.length < width) copy.push("");
    return copy.map(escapeCell);
  });
  const header = normalized[0];
  const body = normalized.slice(1);
  const lines = ["| " + header.join(" | ") + " |", "| " + header.map(() => "---").join(" | ") + " |"];
  for (const row of body) lines.push("| " + row.join(" | ") + " |");
  return lines.map((line) => prefix + line).join("\n");
}

function renderChildren(parentKey, depth, quote, out) {
  const ids = children.get(parentKey) || [];
  let number = 0;
  for (const id of ids) {
    const block = blocks.get(id);
    if (!block || block.isTitle) continue;
    if (block.type === "numbered_list") {
      number += 1;
      renderBlock(block, depth, quote, out, number);
    } else {
      number = 0;
      renderBlock(block, depth, quote, out);
    }
  }
}

const SUPPORTED_TYPES = new Set([
  "text",
  "header",
  "sub_header",
  "sub_sub_header",
  "bulleted_list",
  "numbered_list",
  "to_do",
  "toggle",
  "quote",
  "callout",
  "code",
  "table",
  "divider",
  "page_block",
  "page",
  "collection_view",
  "collection_view_page",
  "table_of_contents",
  "column_list",
  "column",
  "video",
  "embed",
  "bookmark",
  "image",
  "file",
  "audio",
  "pdf",
]);
const skippedTypes = new Map();

function renderBlock(block, depth, quote, out, number) {
  const prefix = (quote ? "> " : "") + "  ".repeat(depth);
  const type = block.type;
  const text = block.text || "";
  const childDepth = depth + 1;
  if (!SUPPORTED_TYPES.has(type)) {
    skippedTypes.set(type, (skippedTypes.get(type) || 0) + 1);
    out.push(prefix + "[" + type + " block not read]");
    renderChildren(block.id, childDepth, quote, out);
    return;
  }

  if (type === "column_list" || type === "column") {
    renderChildren(block.id, depth, quote, out);
    return;
  }
  if (type === "table") {
    out.push(renderTable(block, prefix));
    return;
  }
  if (type === "code") {
    const code = block.text || "";
    let longest = 0;
    for (const match of code.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
    const fence = "`".repeat(Math.max(3, longest + 1));
    const lines = [fence, code, fence];
    out.push(lines.map((line) => (line ? prefix + line : prefix)).join("\n"));
    return;
  }
  if (type === "divider") {
    out.push(prefix + "---");
    return;
  }
  if (type === "table_of_contents") {
    for (const link of block.links || []) {
      const label = link.text || link.link;
      if (label) out.push(prefix + "- " + (link.link ? "[" + label + "](" + link.link + ")" : label));
    }
    return;
  }
  if (type === "collection_view_page" || type === "collection_view") {
    const label = text || "Database";
    const link = block.link || location.href;
    out.push(prefix + "- [" + label + "](" + link + ") (database)");
    return;
  }
  if (type === "page_block" || type === "page") {
    const label = text || "Untitled";
    out.push(prefix + "- " + (block.link ? "[" + label + "](" + block.link + ")" : label));
    return;
  }
  if (type === "header") {
    const marker = block.isToggle ? (block.expanded ? "▾ " : "▸ ") : "";
    out.push(prefix + "# " + marker + text);
    if (block.isToggle) renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "sub_header") {
    const marker = block.isToggle ? (block.expanded ? "▾ " : "▸ ") : "";
    out.push(prefix + "## " + marker + text);
    if (block.isToggle) renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "sub_sub_header") {
    const marker = block.isToggle ? (block.expanded ? "▾ " : "▸ ") : "";
    out.push(prefix + "### " + marker + text);
    if (block.isToggle) renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "bulleted_list") {
    out.push(prefix + "- " + text);
    renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "numbered_list") {
    out.push(prefix + (number || 1) + ". " + text);
    renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "to_do") {
    out.push(prefix + "- [" + (block.checked ? "x" : " ") + "] " + text);
    renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "toggle") {
    out.push(prefix + "- " + (block.expanded ? "▾" : "▸") + " **" + text + "**");
    renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "quote") {
    out.push(prefix + "> " + text);
    renderChildren(block.id, childDepth, true, out);
    return;
  }
  if (type === "callout") {
    const icon = block.icon ? block.icon + " " : "";
    out.push(prefix + "> " + icon + text);
    renderChildren(block.id, childDepth, true, out);
    return;
  }
  if (type === "text") {
    if (text) out.push(prefix + text);
    renderChildren(block.id, childDepth, quote, out);
    return;
  }
  if (type === "video" || type === "embed" || type === "bookmark" || type === "image" || type === "file" || type === "audio" || type === "pdf") {
    const label = text || type;
    if (block.link) out.push(prefix + "[" + label + "](" + block.link + ")");
    else out.push(prefix + "[" + type + "]" + (text ? " " + text : ""));
    return;
  }
  if (text) out.push(prefix + text);
  else if (block.link) out.push(prefix + "[" + block.link + "](" + block.link + ")");
  renderChildren(block.id, childDepth, quote, out);
}

const outputLines = [];
renderChildren(ROOT, 0, false, outputLines);
const content = outputLines.join("\n");
const title = kit.text(titleElement);
const lastEdited = findLastEdited();
const contentBlockCount = Array.from(blocks.values()).filter((block) => !block.isTitle).length;

const notes = [];
const hiddenProperties = Array.from(main.querySelectorAll('[role="button"], button')).find((element) =>
  !element.closest(".notion-page-content") && /^\d+ more propert/i.test(kit.text(element)));
if (hiddenProperties) notes.push(kit.text(hiddenProperties) + " not shown on the page");
if (!complete) notes.push("content may be incomplete: stopped before the end of the page");
const closedToggles = Array.from(blocks.values()).filter((block) => block.isToggle && block.expanded === false);
if (closedToggles.length) {
  notes.push(closedToggles.length + " closed toggle(s) could not be opened; their content is not included");
}
if (contentBlockCount === 0) notes.push("the page has no content blocks");
if (skippedTypes.size) {
  notes.push(
    "left out unsupported block type(s): " +
      Array.from(skippedTypes.entries())
        .map(([type, count]) => count + " " + type)
        .join(", ")
  );
}

const startInput = Number(kit.inputs.start);
const start = Number.isFinite(startInput) && startInput >= 0 ? Math.floor(startInput) : 0;
if (start > content.length && content.length > 0) {
  notes.push("start is past the end of the page content (" + content.length + " characters)");
}

function makeResult(sliceLength) {
  const slice = content.slice(start, start + sliceLength);
  const truncated = start + slice.length < content.length;
  const result = {
    title,
    lastEdited,
    properties: start > 0 ? [] : properties,
    comments: start > 0 ? [] : comments,
    content: slice,
    contentLength: content.length,
    blockCount: contentBlockCount,
    start,
    truncated,
    nextStart: start + slice.length,
  };
  if (truncated) {
    result.note = (notes.length ? notes.join("; ") + "; " : "") + "content was cut; run again with start=" + result.nextStart + " to read on";
  } else if (notes.length) {
    result.note = notes.join("; ");
  }
  return result;
}

let sliceLength = Math.min(58000, content.length);
let result = makeResult(sliceLength);
let guard = 0;
while (JSON.stringify(result).length > 62000 && sliceLength > 500 && guard < 20) {
  sliceLength = Math.max(500, Math.floor(sliceLength * 0.9));
  result = makeResult(sliceLength);
  guard += 1;
}
return result;
