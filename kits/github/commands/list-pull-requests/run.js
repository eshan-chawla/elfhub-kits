// Lists a repository's pull requests, using GitHub's own filter input and pagination.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const state = String(kit.inputs.state || "open").trim();
const query = String(kit.inputs.query || "").trim();
if (!owner || !repo) throw new Error("Give the repository owner and repository name.");
if (!["open", "closed", "all"].includes(state)) throw new Error("state must be open, closed or all.");

const ITEM = '[data-testid="listitem-title-link"]';
const FILTER = "#repo-pulls-dashboard-filter-input";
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
  return /No results matched your search|No pull requests (matched|found)|No (open|closed) pull requests|Welcome to pull requests/i.test(text);
}
function noSkeletons() {
  return kit.findAll('[data-testid*="skeleton"]').length === 0;
}

function stateAndDraft(li) {
  const icon = li.querySelector(
    'svg[class*="octicon-git-pull-request"], svg[class*="octicon-git-merge"]'
  );
  const label = ((icon && icon.getAttribute("aria-label")) || "").toLowerCase();
  const className = (icon && icon.getAttribute("class")) || "";
  const draft = /draft/.test(label) || /octicon-git-pull-request-draft/.test(className);
  let itemState = "open";
  if (/merged/.test(label) || /octicon-git-merge/.test(className)) itemState = "merged";
  else if (/closed/.test(label) || /octicon-git-pull-request-closed/.test(className)) itemState = "closed";
  else if (/open|draft/.test(label) || /fgColor-open|fgColor-draft/.test(className)) itemState = "open";
  return { state: itemState, draft };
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
function pullFromLink(link) {
  const href = link.getAttribute("href") || "";
  const linkUrl = new URL(href, location.origin).href;
  const li = link.closest("li");
  const numberMatch = linkUrl.match(/\/pull\/(\d+)/);
  if (!li || !numberMatch) return null;
  const stateInfo = stateAndDraft(li);
  return {
    number: Number(numberMatch[1]),
    title: kit.text(link),
    state: stateInfo.state,
    draft: stateInfo.draft,
    author: authorOf(li),
    labels: labelsOf(li),
    comments: commentsOf(li),
    reviewState: reviewStateOf(li),
    link: linkUrl,
  };
}
function pageTotal() {
  const mainText = kit.text(kit.find("main"));
  if (state === "all") {
    const match = mainText.match(/\b([\d,]+)\s+results?\b/i);
    return match ? Number(match[1].replace(/,/g, "")) : undefined;
  }
  const label = state === "closed" ? "Closed" : "Open";
  for (const anchor of kit.findAll("main a[href]")) {
    const href = anchor.getAttribute("href") || "";
    if (!href.includes("state%3A" + state)) continue;
    const text = kit.text(anchor);
    if (!new RegExp("^" + label + "\\s", "i").test(text)) continue;
    const count = text.match(/([\d,]+)/);
    if (count) return Number(count[1].replace(/,/g, ""));
  }
  const fallback = mainText.match(new RegExp("\\b" + label + "\\s+([\\d,]+)", "i"));
  return fallback ? Number(fallback[1].replace(/,/g, "")) : undefined;
}

const filter = await kit.waitFor(FILTER, 20000).catch(() => null);
if (!filter) {
  throw new Error("The repository's pull requests page didn't load: check the owner and repository name.");
}
await waitForCondition(
  () => document.readyState === "complete" && noSkeletons()
    && (kit.findAll(ITEM).length > 0 || emptyMessageShown()),
  20000,
  "The pull requests list didn't load: check the owner and repository name."
);

const desired = "is:pr" + (state === "all" ? "" : " state:" + state) + (query ? " " + query : "");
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
  if (!applied) throw new Error("GitHub's pull request filter didn't apply: the page still shows a different search.");
}

await waitForCondition(
  () => noSkeletons() && (kit.findAll(ITEM).length > 0 || emptyMessageShown()),
  15000,
  "The pull requests list didn't load after applying the filter."
);
if (state !== "all") {
  await waitForCondition(
    () => {
      const items = kit.findAll(ITEM);
      if (!items.length) return emptyMessageShown();
      return items.every((link) => {
        const li = link.closest("li");
        const itemState = li ? stateAndDraft(li).state : "";
        if (!itemState) return true;
        if (state === "closed") return itemState === "closed" || itemState === "merged";
        return itemState === state;
      });
    },
    8000,
    "The pull requests list still shows the previous state's pull requests."
  );
}

const total = pageTotal();
const pullRequests = [];
const seen = new Set();
let pagesRead = 0;
let currentPage = Number(new URLSearchParams(location.search).get("page") || "1");

while (pagesRead < MAX_PAGES) {
  const links = kit.findAll(ITEM);
  for (const link of links) {
    const pull = pullFromLink(link);
    if (!pull || seen.has(pull.link)) continue;
    seen.add(pull.link);
    pullRequests.push(pull);
  }
  pagesRead += 1;
  if (total !== undefined && pullRequests.length >= total) break;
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
    "The next page of pull requests didn't load."
  );
  currentPage = targetPage;
}

if (!pullRequests.length) {
  if (!emptyMessageShown()) {
    throw new Error("The pull requests list is empty but GitHub didn't show its empty-results message; the page may not have loaded properly.");
  }
  const result = { count: 0, pullRequests: [] };
  if (total !== undefined) result.pageTotal = total;
  return result;
}

const result = { count: pullRequests.length, pullRequests };
if (total !== undefined) result.pageTotal = total;
const nextAfter = kit.find('nav[aria-label="Pagination"] a[rel="next"], a[rel="next"]');
const morePages = Boolean(nextAfter && visible(nextAfter) && nextAfter.getAttribute("aria-disabled") !== "true");
if ((total !== undefined && pullRequests.length < total) || morePages) {
  result.note =
    "Showing " + pullRequests.length + (total !== undefined ? " of " + total : "") +
    " matching pull requests (the first " + pagesRead + " page" + (pagesRead === 1 ? "" : "s") +
    "); narrow the query or open GitHub for the rest.";
}
return result;
