// Lists the user's assigned, created or review-requested open issues and pull requests.
const role = String(kit.inputs.role || "").trim();
const QUERIES = {
  "assigned": "assignee:@me state:open archived:false",
  "created": "author:@me state:open archived:false",
  "review-requested": "review-requested:@me state:open archived:false",
};
if (!QUERIES[role]) throw new Error("role must be assigned, created or review-requested.");

const ITEM = '[data-testid="issue-listitem-title-link"], [data-testid="listitem-title-link"]';
const FILTER = "#issues-dashboard-surface-filter-input";
const MAX_PAGES = 5;
const desired = QUERIES[role];

function normalize(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}
function setFieldValue(field, value) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
async function waitForCondition(check, milliseconds, message) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (check()) return true;
    await kit.sleep(150);
  }
  throw new Error(message);
}
function emptyMessageShown() {
  const text = kit.text(kit.find("main"));
  return /No results matched your search|No issues or pull requests|No results/i.test(text);
}
function noSkeletons() {
  return kit.findAll('[data-testid*="skeleton"]').length === 0;
}
function authorOf(li) {
  const element = li.querySelector('[data-testid="author-filter-link"]');
  if (!element) return "";
  const label = (element.getAttribute("aria-label") || "").match(/^Filter by author\s+(.+)$/i);
  if (label) return label[1].trim();
  const hovercard = (element.getAttribute("data-hovercard-url") || "").match(/\/users\/([^/]+)\/hovercard/i);
  if (hovercard) {
    try { return decodeURIComponent(hovercard[1]); } catch (error) { return hovercard[1]; }
  }
  return kit.text(element).replace(/^Filter by author\s+/i, "").trim();
}
function labelsOf(li) {
  const labels = [];
  for (const button of li.querySelectorAll('button[aria-label^="Filter by label "]')) {
    const name = (button.getAttribute("aria-label") || "").replace(/^Filter by label\s+/i, "").trim();
    if (name && !labels.includes(name)) labels.push(name);
  }
  return labels;
}
function commentsOf(li) {
  const icon = li.querySelector("svg.octicon-comment");
  if (!icon) return 0;
  const label = icon.getAttribute("aria-label") || "";
  const labelled = label.match(/(\d+)\s+comment/i);
  if (labelled) return Number(labelled[1]);
  const counted = kit.text(icon.parentElement).match(/\b(\d+)\b/);
  return counted ? Number(counted[1]) : 0;
}
function reviewStateOf(li) {
  const holder = li.querySelector('[data-testid="review-decision-icon"]');
  if (!holder) return "";
  const button = holder.querySelector("button");
  const label = (button && button.getAttribute("aria-label")) || "";
  const matched = label.match(/^Filter by review:\s*(.+)$/i);
  if (matched) return matched[1].trim();
  return kit.text(button || holder);
}
function stateInfo(li, type) {
  if (type === "pull_request") {
    const icon = li.querySelector('svg[class*="octicon-git-pull-request"], svg[class*="octicon-git-merge"]');
    const label = ((icon && icon.getAttribute("aria-label")) || "").toLowerCase();
    const className = (icon && icon.getAttribute("class")) || "";
    const draft = /draft/.test(label) || /octicon-git-pull-request-draft/.test(className);
    let state = "open";
    if (/merged/.test(label) || /octicon-git-merge/.test(className)) state = "merged";
    else if (/closed/.test(label) || /octicon-git-pull-request-closed/.test(className)) state = "closed";
    else if (/open|draft/.test(label) || /fgColor-open|fgColor-draft/.test(className)) state = "open";
    return { state, draft };
  }
  const icon = li.querySelector(
    'svg[class*="octicon-issue-"], svg[class*="octicon-skip"], svg[class*="open__"], svg[class*="done__"], svg[class*="muted__"]'
  );
  let state = "open";
  if (icon) {
    const className = icon.getAttribute("class") || "";
    if (/octicon-issue-opened|\bopen__/.test(className)) state = "open";
    else if (/octicon-issue-closed|octicon-skip|\bdone__|\bmuted__/.test(className)) state = "closed";
  } else {
    const fallback = li.querySelector('svg[role="img"]');
    const label = ((fallback && fallback.getAttribute("aria-label")) || "").toLowerCase();
    if (/done|not planned|closed/.test(label)) state = "closed";
  }
  return { state, draft: false };
}
function itemFromLink(link) {
  const href = link.getAttribute("href") || "";
  const linkUrl = new URL(href, location.origin).href;
  const li = link.closest("li");
  const parsed = new URL(linkUrl);
  const parts = parsed.pathname.split("/").filter(Boolean);
  const numberMatch = parsed.pathname.match(/\/(?:issues|pull)\/(\d+)/);
  if (!li || !numberMatch || parts.length < 2) return null;
  const type = /\/pull\//.test(parsed.pathname) ? "pull_request" : "issue";
  const info = stateInfo(li, type);
  return {
    type,
    repository: decodeURIComponent(parts[0]) + "/" + decodeURIComponent(parts[1]),
    number: Number(numberMatch[1]),
    title: kit.text(link),
    state: info.state,
    draft: info.draft,
    reviewState: type === "pull_request" ? reviewStateOf(li) : "",
    author: authorOf(li),
    labels: labelsOf(li),
    comments: commentsOf(li),
    link: linkUrl,
  };
}
function pageTotal() {
  const match = kit.text(kit.find("main")).match(/\b([\d,]+)\s+results?\b/i);
  return match ? Number(match[1].replace(/,/g, "")) : undefined;
}

const filter = await kit.waitFor(FILTER, 20000).catch(() => null);
if (!filter) {
  throw new Error("GitHub's issue search page didn't load: are you signed in?");
}
await waitForCondition(
  () => document.readyState === "complete" && Boolean(kit.find(FILTER)),
  20000,
  "GitHub's issue search page didn't finish loading."
);

let applied = false;
for (let attempt = 0; attempt < 4 && !applied; attempt += 1) {
  filter.focus();
  setFieldValue(filter, desired);
  for (const type of ["keydown", "keyup"]) {
    filter.dispatchEvent(
      new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (normalize(filter.value) === desired
      && normalize(new URLSearchParams(location.search).get("q") || "") === desired) {
      applied = true;
      break;
    }
    await kit.sleep(150);
  }
}
if (!applied) throw new Error("GitHub's work search didn't apply: the page still shows a different search.");

await waitForCondition(
  () => noSkeletons() && (kit.findAll(ITEM).length > 0 || emptyMessageShown()),
  15000,
  "The work list didn't load after applying the search."
);

const total = pageTotal();
const items = [];
const seen = new Set();
let pagesRead = 0;
let currentPage = Number(new URLSearchParams(location.search).get("page") || "1");

while (pagesRead < MAX_PAGES) {
  const links = kit.findAll(ITEM);
  for (const link of links) {
    const item = itemFromLink(link);
    if (!item || seen.has(item.link)) continue;
    seen.add(item.link);
    items.push(item);
  }
  pagesRead += 1;
  if (total !== undefined && items.length >= total) break;
  if (kit.timeLeft() < 6000) break;
  const next = kit.find('nav[aria-label="Pagination"] a[rel="next"], a[rel="next"]');
  if (!next || !visible(next) || next.getAttribute("aria-disabled") === "true") break;
  const targetUrl = new URL(next.getAttribute("href") || "", location.origin);
  const pageParameter = targetUrl.searchParams.get("page");
  const targetPage = pageParameter ? Number(pageParameter) : currentPage + 1;
  const beforeFirst = links[0] ? links[0].getAttribute("href") || "" : "";
  next.click();
  await waitForCondition(
    () => {
      const nowLinks = kit.findAll(ITEM);
      if (!nowLinks.length || !noSkeletons()) return false;
      const firstHref = nowLinks[0].getAttribute("href") || "";
      const nowPage = Number(new URLSearchParams(location.search).get("page") || "1");
      return firstHref && firstHref !== beforeFirst && nowPage === targetPage;
    },
    15000,
    "The next page of your work didn't load."
  );
  currentPage = targetPage;
}

if (!items.length) {
  if (!emptyMessageShown()) {
    throw new Error("The work list is empty but GitHub didn't show its empty-results message; the page may not have loaded properly.");
  }
  const result = { count: 0, role, items: [] };
  if (total !== undefined) result.pageTotal = total;
  return result;
}

const result = { count: items.length, role, items };
if (total !== undefined) result.pageTotal = total;
const nextAfter = kit.find('nav[aria-label="Pagination"] a[rel="next"], a[rel="next"]');
const morePages = Boolean(nextAfter && visible(nextAfter) && nextAfter.getAttribute("aria-disabled") !== "true");
if ((total !== undefined && items.length < total) || morePages) {
  result.note =
    "Showing " + items.length + (total !== undefined ? " of " + total : "") +
    " matching items (the first " + pagesRead + " page" + (pagesRead === 1 ? "" : "s") +
    "); open GitHub for the rest.";
}
return result;
