// Searches the signed-in Notion workspace with Notion's own search.
const query = String(kit.inputs.query === undefined ? "" : kit.inputs.query).trim();
if (!query) throw new Error("Give something to search for.");
const requestedLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(requestedLimit) && requestedLimit >= 1 ? Math.floor(requestedLimit) : 50;

function isVisible(element) {
  if (!element) return false;
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.display !== "none";
}

function searchButton() {
  const buttons = kit.findAll('button, [role="button"]').filter(isVisible);
  return (
    buttons.find((button) => /^search(\b| or ask)/i.test((button.getAttribute("aria-label") || "").trim())) ||
    buttons.find((button) => /^search\b/i.test(kit.text(button)))
  );
}

let button = null;
const buttonDeadline = Date.now() + 20000;
while (Date.now() < buttonDeadline) {
  button = searchButton();
  if (button) break;
  await kit.sleep(200);
}
if (!button) {
  throw new Error("Notion's search button didn't appear: are you signed in and is the left sidebar open?");
}
button.click();

let input = null;
const inputDeadline = Date.now() + 10000;
while (Date.now() < inputDeadline) {
  const dialog = kit.find('[role="dialog"]');
  input = dialog ? dialog.querySelector('input[role="combobox"], [role="combobox"], input') : null;
  if (input && isVisible(input)) break;
  await kit.sleep(100);
}
if (!input) throw new Error("Notion's search box didn't open.");

input.focus();
if (document.activeElement !== input) throw new Error("Couldn't focus Notion's search box.");
const inputPrototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
const valueDescriptor = Object.getOwnPropertyDescriptor(inputPrototype, "value");
if (!valueDescriptor || !valueDescriptor.set) throw new Error("Couldn't set Notion's search box.");
valueDescriptor.set.call(input, query);
input.dispatchEvent(new Event("input", { bubbles: true }));

function dialogElement() {
  return kit.find('[role="dialog"]');
}

function listboxElement() {
  const dialog = dialogElement();
  return dialog ? dialog.querySelector('[role="listbox"]') : null;
}

function reportedTotal() {
  const listbox = listboxElement();
  if (!listbox) return null;
  const text = listbox.innerText || "";
  const match = text.match(/Search results \((\d[\d,]*)\)/);
  return match ? parseInt(match[1].replace(/,/g, ""), 10) : null;
}

function showsEmptyMessage() {
  const dialog = dialogElement();
  if (!dialog) return false;
  const text = (dialog.innerText || "").trim();
  return /no results|nothing found|no pages|didn't match|no matches/i.test(text) && !dialog.querySelector('[role="option"]');
}

let total = null;
const resultsDeadline = Date.now() + 18000;
while (Date.now() < resultsDeadline) {
  total = reportedTotal();
  if (total !== null || showsEmptyMessage()) break;
  await kit.sleep(200);
}

if (total === null && showsEmptyMessage()) {
  return { count: 0, pageTotal: 0, results: [], note: "no pages or databases matched this query" };
}
if (total === null && !dialogElement()?.querySelector('[role="option"]')) {
  throw new Error("Notion's search didn't show results for this query.");
}
if (!input.isConnected || input.value !== query) {
  throw new Error("Notion's search box didn't keep the query.");
}

const BADGES = new Set([
  "Database",
  "Page",
  "Template",
  "Current Page",
  "Person",
  "People",
  "Teamspace",
  "Workspace",
  "AI",
  "Chat",
  "Agent",
  "Meeting",
  "Document",
  "Folder",
  "Collection",
  "View",
]);

function titleAndType(option) {
  const holder = option.querySelector('[data-popup-origin="true"]');
  const root = holder ? holder.querySelector('[role="presentation"]') || holder : null;
  if (!root) return { title: kit.text(option), type: "page" };
  const wrap = root.firstElementChild || root;
  const parts = Array.from(wrap.children);
  const badges = [];
  while (parts.length > 1 && BADGES.has(kit.text(parts[parts.length - 1]))) {
    badges.unshift(kit.text(parts.pop()));
  }
  let title = parts.length ? parts.map((part) => kit.text(part)).join("").trim() : "";
  if (!title) title = kit.text(wrap).trim();
  const type = badges.some((badge) => /^Database$/i.test(badge)) ? "database" : "page";
  return { title, type };
}

function textSegments(root) {
  const segments = [];
  const walk = (element) => {
    const own = Array.from(element.childNodes)
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (own) segments.push(own);
    for (const child of element.children) walk(child);
  };
  walk(root);
  return segments;
}

function subtitleOf(option) {
  const holder = option.querySelector('[data-popup-origin="true"]');
  if (!holder) return null;
  if (holder.nextElementSibling) return holder.nextElementSibling;
  const content = holder.parentElement;
  if (!content) return null;
  return (
    Array.from(content.children).find(
      (child) => child !== holder && kit.text(child).length > 0 && !child.querySelector('[data-popup-origin="true"]')
    ) || null
  );
}

function locationAndEdited(option) {
  const subtitle = subtitleOf(option);
  if (!subtitle) return { location: "", lastEdited: "" };
  const locationParts = [];
  let lastEdited = "";
  for (const segment of textSegments(subtitle)) {
    if (segment === "•" || segment === "·") continue;
    if (/^Edited\b/i.test(segment)) {
      lastEdited = segment.replace(/^Edited\s*/i, "").trim();
      continue;
    }
    locationParts.push(segment);
  }
  return { location: locationParts.join(" / "), lastEdited };
}

function linkOf(option) {
  const anchor =
    option.closest("a[href]") ||
    option.querySelector("a[href]") ||
    (option.parentElement ? option.parentElement.closest("a[href]") : null);
  if (!anchor) return "";
  try {
    const url = new URL(anchor.getAttribute("href"), location.origin);
    url.searchParams.delete("qid");
    return url.href;
  } catch (error) {
    return "";
  }
}

function extractOption(option) {
  const { title, type } = titleAndType(option);
  const { location: where, lastEdited } = locationAndEdited(option);
  return { title, location: where, type, lastEdited, link: linkOf(option) };
}

const collected = new Map();
const order = [];

function collectOptions() {
  const dialog = dialogElement();
  if (!dialog) return;
  for (const option of Array.from(dialog.querySelectorAll('[role="option"]'))) {
    const item = extractOption(option);
    if (!item.title && !item.link) continue;
    const key = item.link || item.title + "\u0001" + item.location + "\u0001" + item.lastEdited;
    if (!collected.has(key)) {
      collected.set(key, item);
      order.push(key);
    }
  }
}

function resultScroller() {
  const dialog = dialogElement();
  if (!dialog) return null;
  const scrollable = Array.from(dialog.querySelectorAll("*")).filter(
    (element) => element.scrollHeight > element.clientHeight + 10 && element.clientHeight > 50
  );
  return (
    scrollable.find((element) => (element.getAttribute("class") || "").includes("notion-scroller")) ||
    scrollable[0] ||
    dialog.querySelector('[role="listbox"]')
  );
}

collectOptions();
const wanted = total !== null ? Math.min(total, limit) : limit;
let quietRounds = 0;
let steps = 0;
while (collected.size < wanted && kit.timeLeft() > 2500 && steps < 250) {
  const before = collected.size;
  const scroller = resultScroller();
  if (scroller) {
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3;
    if (atBottom) {
      await kit.sleep(600);
      collectOptions();
      if (collected.size === before) quietRounds += 1;
      else quietRounds = 0;
      if (quietRounds >= 2) break;
    } else {
      scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.max(120, scroller.clientHeight * 0.7));
      await kit.sleep(450);
      collectOptions();
      quietRounds = 0;
    }
  } else {
    await kit.sleep(500);
    collectOptions();
    if (collected.size === before) quietRounds += 1;
    else quietRounds = 0;
    if (quietRounds >= 2) break;
  }
  steps += 1;
}
collectOptions();

const keys = order.slice(0, limit);
const results = keys.map((key) => collected.get(key));
const result = { count: results.length, results };
if (total !== null) result.pageTotal = total;

const notes = [];
if (!results.length) {
  notes.push("no pages or databases matched this query");
} else if (total !== null && results.length < total) {
  if (results.length >= limit && limit < total) {
    notes.push("showing the first " + results.length + " of " + total + " results Notion reports; raise limit or narrow the query");
  } else {
    notes.push("list may be incomplete: loaded " + results.length + " of " + total + " results Notion reports");
  }
} else if (total === null && collected.size < wanted) {
  notes.push("list may be incomplete: Notion's search stopped loading after " + results.length + " results");
}
if (notes.length) result.note = notes.join("; ");

while (JSON.stringify(result).length > 62000 && result.results.length > 1) {
  result.results.pop();
  result.count = result.results.length;
  result.note = "result was cut to " + result.count + " results to stay under 64,000 characters; narrow the query";
}
return result;
