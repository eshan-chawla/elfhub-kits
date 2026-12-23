// Lists a repository's issues, using GitHub's own filter input and pagination.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const state = String(kit.inputs.state || "open").trim();
const query = String(kit.inputs.query || "").trim();
if (!owner || !repo) throw new Error("Give the repository owner and repository name.");
if (!["open", "closed", "all"].includes(state)) throw new Error("state must be open, closed or all.");

const ITEM = '[data-testid="issue-listitem-title-link"]';
const FILTER = "#issues-index-filter-input";
const MAX_PAGES = 5;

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
  return /No results matched your search|No issues (matched|found)|No (open|closed) issues|Welcome to issues/i.test(text);
}
function noSkeletons() {
  return kit.findAll('[data-testid*="skeleton"]').length === 0;
}

function stateOf(li) {
  const icon = li.querySelector(
    'svg[class*="octicon-issue-"], svg[class*="octicon-skip"], svg[class*="open__"], svg[class*="done__"], svg[class*="muted__"]'
  );
  if (icon) {
    const className = icon.getAttribute("class") || "";
    if (/octicon-issue-opened|\bopen__/.test(className)) return "open";
    if (/octicon-issue-closed|octicon-skip|\bdone__|\bmuted__/.test(className)) return "closed";
  }
  for (const svg of li.querySelectorAll('svg[role="img"]')) {
    const label = (svg.getAttribute("aria-label") || "").toLowerCase();
    const className = svg.getAttribute("class") || "";
    if (/comment|linked pull|draft|pull-request|git-pull|git-merge/.test(label + " " + className)) continue;
    if (/done|not planned|closed/.test(label)) return "closed";
    if (/backlog|in progress|in review|open|todo/.test(label)) return "open";
  }
  return "";
}

function authorOf(li) {
  const element = li.querySelector('[data-testid="author-filter-link"]');
  if (!element) return "";
  const label = (element.getAttribute("aria-label") || "").match(/^Filter by author\s+(.+)$/i);
  if (label) return label[1].trim();
  const hovercard = (element.getAttribute("data-hovercard-url") || "").match(/\/users\/([^/]+)\/hovercard/i);
  if (hovercard) {
    try {
      return decodeURIComponent(hovercard[1]);
    } catch (error) {
      return hovercard[1];
    }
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
  const container = icon.parentElement;
  const counted = kit.text(container).match(/\b(\d+)\b/);
  return counted ? Number(counted[1]) : 0;
}

function issueFromLink(link) {
  const href = link.getAttribute("href") || "";
  const linkUrl = new URL(href, location.origin).href;
  const li = link.closest("li");
  const numberMatch = linkUrl.match(/\/issues\/(\d+)/);
  if (!li || !numberMatch) return null;
  return {
    number: Number(numberMatch[1]),
    title: kit.text(link),
    state: stateOf(li),
    author: authorOf(li),
    labels: labelsOf(li),
    comments: commentsOf(li),
    link: linkUrl,
  };
}

function pageTotal() {
  const mainText = kit.text(kit.find("main"));
  if (state === "all") {
    const match = mainText.match(/\b([\d,]+)\s+results?\b/i);
    return match ? Number(match[1].replace(/,/g, "")) : undefined;
  }
  const stateNav = kit.find('ul[aria-label="Filter issues by state"]');
  if (stateNav) {
    const selected = stateNav.querySelector('a[aria-current="true"]')
      || Array.from(stateNav.querySelectorAll("a")).find((anchor) =>
        new RegExp("state%3A" + state, "i").test(anchor.getAttribute("href") || ""));
    if (selected) {
      const count = kit.text(selected).match(/([\d,]+)/);
      if (count) return Number(count[1].replace(/,/g, ""));
    }
  }
  const fallback = mainText.match(new RegExp("\\b" + (state === "closed" ? "Closed" : "Open") + "\\s+([\\d,]+)", "i"));
  return fallback ? Number(fallback[1].replace(/,/g, "")) : undefined;
}

const filter = await kit.waitFor(FILTER, 20000).catch(() => null);
if (!filter) {
  throw new Error("The repository's issues page didn't load: check the owner and repository name, and that Issues is enabled.");
}

await waitForCondition(
  () => document.readyState === "complete" && noSkeletons()
    && (kit.findAll(ITEM).length > 0 || emptyMessageShown()),
  20000,
  "The issues list didn't load: check the owner and repository name, and that Issues is enabled."
);

const desired = "is:issue" + (state === "all" ? "" : " state:" + state) + (query ? " " + query : "");
if (normalize(filter.value) !== desired) {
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
  if (!applied) {
    throw new Error("GitHub's issue filter didn't apply: the page still shows a different search.");
  }
}

await waitForCondition(
  () => noSkeletons() && (kit.findAll(ITEM).length > 0 || emptyMessageShown()),
  15000,
  "The issues list didn't load after applying the filter."
);
if (state !== "all") {
  await waitForCondition(
    () => {
      const items = kit.findAll(ITEM);
      if (!items.length) return emptyMessageShown();
      return items.every((link) => {
        const li = link.closest("li");
        const itemState = li ? stateOf(li) : "";
        return !itemState || itemState === state;
      });
    },
    8000,
    "The issues list still shows the previous state's issues."
  );
}

const total = pageTotal();
const issues = [];
const seen = new Set();
let pagesRead = 0;
let currentPage = Number(new URLSearchParams(location.search).get("page") || "1");

while (pagesRead < MAX_PAGES) {
  const links = kit.findAll(ITEM);
  for (const link of links) {
    const issue = issueFromLink(link);
    if (!issue || seen.has(issue.link)) continue;
    seen.add(issue.link);
    issues.push(issue);
  }
  pagesRead += 1;
  if (total !== undefined && issues.length >= total) break;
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
    "The next page of issues didn't load."
  );
  currentPage = targetPage;
}

if (!issues.length) {
  if (!emptyMessageShown()) {
    throw new Error("The issues list is empty but GitHub didn't show its empty-results message; the page may not have loaded properly.");
  }
  const result = { count: 0, issues: [] };
  if (total !== undefined) result.pageTotal = total;
  return result;
}

const result = { count: issues.length, issues };
if (total !== undefined) result.pageTotal = total;
const nextAfter = kit.find('nav[aria-label="Pagination"] a[rel="next"], a[rel="next"]');
const morePages = Boolean(nextAfter && visible(nextAfter) && nextAfter.getAttribute("aria-disabled") !== "true");
if ((total !== undefined && issues.length < total) || morePages) {
  result.note =
    "Showing " + issues.length + (total !== undefined ? " of " + total : "") +
    " matching issues (the first " + pagesRead + " page" + (pagesRead === 1 ? "" : "s") +
    "); narrow the query or open GitHub for the rest.";
}
return result;
