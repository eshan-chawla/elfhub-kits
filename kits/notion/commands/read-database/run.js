// Reads the visible view of a Notion database by link or id.
const rawPage = String(kit.inputs.page === undefined ? "" : kit.inputs.page).trim();
if (!rawPage) throw new Error("Give a Notion database page link or 32-character id.");
const requestedLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(requestedLimit) && requestedLimit >= 1 ? Math.floor(requestedLimit) : 100;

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
    throw new Error("That isn't a Notion database page link or 32-character id.");
  }
  const query = params.toString();
  return { id, uuid: formatUuid(id), path: "/p/" + id + (query ? "?" + query : "") };
}

const target = parseTarget(rawPage);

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
  throw new Error("The database page didn't open: check the link or id, and that you're signed in to Notion.");
}
let body = null;
const bodyDeadline = Date.now() + 8000;
while (Date.now() < bodyDeadline) {
  main = mainElement();
  body = main ? main.querySelector(".notion-collection-view-body") : null;
  if (body) break;
  await kit.sleep(150);
}
if (!body) {
  throw new Error("No database view was found on that page: give a link or id of a Notion database page.");
}

function absoluteLink(href) {
  if (!href) return "";
  try {
    return new URL(href, location.origin).href;
  } catch (error) {
    return "";
  }
}

function viewNameOf(scopeBody) {
  let container = scopeBody;
  while (container && container !== main) {
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).filter((tab) => tab.getBoundingClientRect().width > 0);
    if (tabs.length) {
      const selected = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") || tabs[0];
      return kit.text(selected);
    }
    container = container.parentElement;
  }
  const tabs = Array.from(main.querySelectorAll('[role="tab"]')).filter((tab) => tab.getBoundingClientRect().width > 0);
  const selected = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") || tabs[0];
  return selected ? kit.text(selected) : "";
}

function detectViewType(scopeBody) {
  if (scopeBody.querySelector(".notion-table-view")) return "table";
  if (scopeBody.querySelector(".notion-board-view")) return "board";
  if (scopeBody.querySelector(".notion-list-view")) return "list";
  if (scopeBody.querySelector(".notion-gallery-view")) return "gallery";
  if (scopeBody.querySelector(".notion-calendar-view")) return "calendar";
  if (scopeBody.querySelector(".notion-timeline-view")) return "timeline";
  return "other";
}

function viewScroller(scopeBody) {
  if (scopeBody.scrollHeight > scopeBody.clientHeight + 10 && scopeBody.clientHeight > 100) return scopeBody;
  const candidates = [scopeBody, ...Array.from(scopeBody.querySelectorAll("*"))].filter(
    (element) => element.scrollHeight > element.clientHeight + 10 && element.clientHeight > 100
  );
  if (candidates.length) {
    return (
      candidates.find((element) => (element.getAttribute("class") || "").includes("notion-scroller")) || candidates[0]
    );
  }
  let element = scopeBody.parentElement;
  while (element && element !== document.body) {
    if (element.scrollHeight > element.clientHeight + 10 && element.clientHeight > 100) return element;
    element = element.parentElement;
  }
  return null;
}

function emptyMessageShown(scopeBody) {
  const text = (scopeBody.innerText || "").trim();
  return /no results|no pages|no items|nothing (here|found)|empty/i.test(text);
}

const viewDeadline = Date.now() + 12000;
while (Date.now() < viewDeadline) {
  if (
    body.querySelector(".notion-table-view, .notion-board-view, .notion-list-view, .notion-gallery-view, .notion-calendar-view, .notion-timeline-view") ||
    body.querySelector(".notion-collection-item") ||
    body.querySelector('[role="tab"]') ||
    emptyMessageShown(body)
  ) {
    break;
  }
  await kit.sleep(150);
}
await kit.sleep(150);
let viewName = viewNameOf(body);
let viewType = detectViewType(body);
const columns = [];
const rows = new Map();
const order = [];
let valueTruncated = false;

function truncateValue(value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  if (text.length > 4000) {
    valueTruncated = true;
    return text.slice(0, 4000) + " …";
  }
  return text;
}

function addRow(key, row) {
  if (!key) return;
  if (!rows.has(key)) {
    rows.set(key, row);
    order.push(key);
  }
}

function cellText(cell) {
  const checkbox = cell.querySelector('input[type="checkbox"]');
  if (checkbox) return checkbox.checked ? "checked" : "unchecked";
  const leaves = Array.from(cell.querySelectorAll("[data-content-editable-leaf]")).filter(
    (leaf) => leaf.closest(".notion-table-view-cell, td, [role='gridcell']") === cell || cell.contains(leaf)
  );
  if (leaves.length) {
    return leaves.map((leaf) => (leaf.innerText || leaf.textContent || "").replace(/\s+/g, " ").trim()).join(" ").trim();
  }
  return kit.text(cell);
}

function tableHeaderColumns(scopeBody) {
  const headerRow = scopeBody.querySelector(".notion-table-view-header-row");
  if (headerRow) {
    const cells = Array.from(headerRow.querySelectorAll(".notion-table-view-header-cell, .notion-table-view-cell"));
    const names = [];
    for (const cell of cells) {
      const classes = cell.getAttribute("class") || "";
      if (/add-column|add-property/i.test(classes)) continue;
      const text = kit.text(cell).replace(/^\+$/, "").trim();
      if (text) names.push(text);
      else if (!cell.querySelector("svg") && cell.children.length === 0) names.push("Column " + (names.length + 1));
    }
    if (names.length) return names;
  }
  return Array.from(scopeBody.querySelectorAll('[role="columnheader"]')).map((cell) => kit.text(cell)).filter(Boolean);
}

function tableRowElements(scopeBody) {
  const items = Array.from(scopeBody.querySelectorAll(".notion-collection-item")).filter(
    (element) => !element.closest(".notion-table-view-header-row")
  );
  if (items.length) return items;
  return Array.from(scopeBody.querySelectorAll(".notion-table-view-row")).filter(
    (element) => !(element.getAttribute("class") || "").includes("header")
  );
}

function collectTableSnapshot(scopeBody) {
  if (!columns.length) {
    const found = tableHeaderColumns(scopeBody);
    for (const name of found) if (!columns.includes(name)) columns.push(name);
  }
  const rowElements = tableRowElements(scopeBody);
  for (const element of rowElements) {
    const cellElements = Array.from(element.querySelectorAll(".notion-table-view-cell"));
    const cells = cellElements.length ? cellElements.map(cellText) : [];
    const firstCell = cellElements[0];
    const linkAnchor =
      (firstCell && firstCell.querySelector("a[href]")) || element.querySelector("a[href]");
    const link = linkAnchor ? absoluteLink(linkAnchor.getAttribute("href")) : "";
    const blockId = element.getAttribute("data-block-id") || (element.querySelector("[data-block-id]") && element.querySelector("[data-block-id]").getAttribute("data-block-id")) || "";
    const key = blockId || link || cells.join("\u0001");
    if (!key) continue;
    if (cells.length > columns.length) {
      while (columns.length < cells.length) columns.push("Column " + (columns.length + 1));
    }
    if (!rows.has(key)) {
      addRow(key, { cells, link });
    }
  }
}

function groupHeaderText(group) {
  const walk = (element) => {
    if (element.matches && element.matches(".notion-collection-item")) return "";
    const children = Array.from(element.children);
    const hasCardDescendant = children.some(
      (child) => child.matches(".notion-collection-item") || Boolean(child.querySelector(".notion-collection-item"))
    );
    if (!hasCardDescendant || element === group) {
      const ownText = kit.text(element);
      if (!hasCardDescendant && ownText) return ownText;
    }
    for (const child of children) {
      if (child.matches(".notion-collection-item")) continue;
      const text = walk(child);
      if (text) return text;
    }
    return "";
  };
  return walk(group);
}

function collectBoardSnapshot(scopeBody) {
  const groups = Array.from(scopeBody.querySelectorAll(".notion-board-group"));
  groups.forEach((group, index) => {
    let groupName = groupHeaderText(group);
    if (!groupName) groupName = "Column " + (index + 1);
    if (!columns.includes(groupName)) columns.push(groupName);
    const cards = Array.from(group.querySelectorAll(".notion-collection-item"));
    for (const card of cards) {
      const anchor = card.querySelector("a[href]");
      const link = anchor ? absoluteLink(anchor.getAttribute("href")) : "";
      const leaf = card.querySelector("[data-content-editable-leaf]");
      const title = (leaf ? kit.text(leaf) : kit.text(anchor || card)) || kit.text(card);
      const blockId = card.getAttribute("data-block-id") || "";
      const key = blockId || link || title + "\u0001" + groupName;
      if (!key) continue;
      addRow(key, {
        values: { Title: truncateValue(title), Column: truncateValue(groupName) },
        link,
      });
    }
  });
}

function collectGenericSnapshot(scopeBody) {
  const items = Array.from(scopeBody.querySelectorAll(".notion-collection-item"));
  for (const item of items) {
    const anchor = item.querySelector("a[href]");
    const link = anchor ? absoluteLink(anchor.getAttribute("href")) : "";
    const leaf = item.querySelector("[data-content-editable-leaf]");
    const title = (leaf ? kit.text(leaf) : kit.text(anchor || item)) || kit.text(item);
    const blockId = item.getAttribute("data-block-id") || "";
    const key = blockId || link || title;
    if (!key) continue;
    addRow(key, { values: { Title: truncateValue(title) }, link });
  }
}

function collectSnapshot() {
  if (viewType === "table") collectTableSnapshot(body);
  else if (viewType === "board") collectBoardSnapshot(body);
  else collectGenericSnapshot(body);
}

await kit.sleep(300);
let complete = false;
let quietRounds = 0;
let steps = 0;
let scroller = viewScroller(body);
if (scroller) {
  scroller.scrollTop = 0;
  scroller.scrollLeft = 0;
}

while (kit.timeLeft() > 4500 && steps < 500 && rows.size < limit) {
  collectSnapshot();
  if (rows.size >= limit) break;
  scroller = viewScroller(body);
  if (scroller) {
    const canScrollRight = scroller.scrollWidth > scroller.clientWidth + 10 && scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 4;
    const canScrollDown = scroller.scrollHeight > scroller.clientHeight + 10 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4;
    if (canScrollRight) {
      scroller.scrollLeft = Math.min(scroller.scrollWidth, scroller.scrollLeft + Math.max(200, scroller.clientWidth * 0.7));
      await kit.sleep(350);
      quietRounds = 0;
    } else if (canScrollDown) {
      scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.max(180, scroller.clientHeight * 0.5));
      await kit.sleep(350);
      quietRounds = 0;
    } else {
      await kit.sleep(700);
      const before = rows.size;
      collectSnapshot();
      if (rows.size === before) quietRounds += 1;
      else quietRounds = 0;
      if (quietRounds >= 2) {
        complete = true;
        break;
      }
    }
  } else {
    await kit.sleep(500);
    const before = rows.size;
    collectSnapshot();
    if (rows.size === before) quietRounds += 1;
    else quietRounds = 0;
    if (quietRounds >= 2) {
      complete = true;
      break;
    }
  }
  steps += 1;
}
collectSnapshot();
viewName = viewNameOf(body) || viewName;
viewType = detectViewType(body) || viewType;

if (!rows.size) {
  if (emptyMessageShown(body)) {
    const emptyResult = { count: 0, viewName, viewType, columns, rows: [] };
    emptyResult.note = "this view has no rows";
    return emptyResult;
  }
  throw new Error("The database view showed no rows and no empty message: it may still be loading or the view may be empty.");
}

const keys = order.slice(0, limit);
let resultRows = [];
if (viewType === "table") {
  for (const key of keys) {
    const row = rows.get(key);
    const values = {};
    for (let index = 0; index < columns.length; index += 1) {
      values[columns[index]] = truncateValue(row.cells[index] === undefined ? "" : row.cells[index]);
    }
    resultRows.push({ values, link: row.link });
  }
} else {
  for (const key of keys) {
    const row = rows.get(key);
    resultRows.push({ values: row.values, link: row.link });
  }
}

const result = { count: resultRows.length, viewName, viewType, columns, rows: resultRows };
const notes = [];
if (viewType === "board") {
  notes.push("board view: columns are the board's group columns; rows are cards with their title, group column and link (other properties are not shown in this view)");
} else if (viewType !== "table") {
  notes.push("this is a " + viewType + " view; only visible item titles and links are returned");
}
if (resultRows.length >= limit) {
  if (complete) notes.push("showing the first " + resultRows.length + " rows; raise limit if there are more");
  else notes.push("showing the first " + resultRows.length + " rows; more rows exist, raise limit to see more");
} else if (!complete) {
  notes.push("list may be incomplete: stopped before the end of the view");
}
if (valueTruncated) notes.push("some cell values were cut to 4,000 characters");

while (JSON.stringify({ ...result, note: notes.join("; ") }).length > 62000 && result.rows.length > 1) {
  result.rows.pop();
  result.count = result.rows.length;
  notes.push("result was cut to " + result.count + " rows to stay under 64,000 characters; raise limit or narrow the view");
}
if (notes.length) result.note = notes.join("; ");
return result;
