// Lists the signed-in user's own repositories from GitHub's repositories list.
const ITEM_CONTAINER = 'main [data-listview-item-title-container="true"]';
const MAX_PAGES = 5;

function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}
async function waitForCondition(check, milliseconds, message) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (check()) return true;
    await kit.sleep(150);
  }
  throw new Error(message);
}
function noSkeletons() {
  return kit.findAll('[data-testid*="skeleton"]').length === 0;
}
function emptyMessageShown() {
  const text = kit.text(kit.find("main"));
  return /No repositories matched your search|No repositories found|No repositories/i.test(text);
}
function repoItems() {
  return kit.findAll(ITEM_CONTAINER).map((container) => container.closest("li")).filter(Boolean);
}
function pageTotal() {
  const match = kit.text(kit.find("main")).match(/\b([\d,]+)\s+repositories?\b/i);
  return match ? Number(match[1].replace(/,/g, "")) : undefined;
}
function repoFromItem(li) {
  const container = li.querySelector(ITEM_CONTAINER);
  const link = (container || li).querySelector("h4 a[href], a[href]");
  if (!link) return null;
  const href = link.getAttribute("href") || "";
  const linkUrl = new URL(href, location.origin).href;
  const name = kit.text(link);
  if (!name) return null;

  let visibility = "";
  for (const label of li.querySelectorAll('[data-component="Label"]')) {
    const text = kit.text(label);
    if (/^(Public|Private|Internal)$/i.test(text)) { visibility = text; break; }
    if (!visibility && text) visibility = text;
  }
  const descriptionElement = li.querySelector(".repos-list-description");
  const languageElement = li.querySelector('[class*="PrimaryLanguageName"]');
  const times = Array.from(li.querySelectorAll("relative-time"));
  const timeElement = times.find((element) => kit.text(element)) || times[times.length - 1] || null;
  const updated = timeElement
    ? (kit.text(timeElement) || timeElement.getAttribute("title") || timeElement.getAttribute("datetime") || "")
    : "";

  return {
    name,
    visibility,
    description: kit.text(descriptionElement),
    language: kit.text(languageElement),
    updated,
    link: linkUrl,
  };
}

const filter = await kit.waitFor("#repos-finder-filter-input", 20000).catch(() => null);
if (!filter) {
  throw new Error("Your repositories page didn't load: are you signed in to GitHub in this window?");
}
await waitForCondition(
  () => document.readyState === "complete" && noSkeletons()
    && (repoItems().length > 0 || emptyMessageShown()),
  20000,
  "Your repositories list didn't load: are you signed in to GitHub in this window?"
);

const total = pageTotal();
const repos = [];
const seen = new Set();
let pagesRead = 0;
let currentPage = Number(new URLSearchParams(location.search).get("page") || "1");

while (pagesRead < MAX_PAGES) {
  const items = repoItems();
  for (const li of items) {
    const repo = repoFromItem(li);
    if (!repo || seen.has(repo.link)) continue;
    seen.add(repo.link);
    repos.push(repo);
  }
  pagesRead += 1;
  if (total !== undefined && repos.length >= total) break;
  if (kit.timeLeft() < 6000) break;
  const next = kit.find('nav[aria-label*="agination" i] a[rel="next"], nav[aria-label*="agination" i] a[aria-label="Next Page"]');
  if (!next || !visible(next) || next.getAttribute("aria-disabled") === "true") break;
  const targetUrl = new URL(next.getAttribute("href") || "", location.origin);
  const pageParameter = targetUrl.searchParams.get("page");
  const targetPage = pageParameter ? Number(pageParameter) : currentPage + 1;
  const beforeLink = items[0] ? items[0].querySelector("h4 a[href], a[href]") : null;
  const beforeFirst = beforeLink ? beforeLink.getAttribute("href") || "" : "";
  let loadedNext = false;
  for (let attempt = 0; attempt < 3 && !loadedNext; attempt += 1) {
    const currentNext = kit.find('nav[aria-label*="agination" i] a[rel="next"], nav[aria-label*="agination" i] a[aria-label="Next Page"]');
    if (!currentNext || !visible(currentNext) || currentNext.getAttribute("aria-disabled") === "true") break;
    currentNext.click();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && kit.timeLeft() > 1000) {
      const nowItems = repoItems();
      if (nowItems.length && noSkeletons()) {
        const firstLink = nowItems[0].querySelector("h4 a[href], a[href]");
        const firstHref = firstLink ? firstLink.getAttribute("href") || "" : "";
        const nowPage = Number(new URLSearchParams(location.search).get("page") || "1");
        if (firstHref && firstHref !== beforeFirst && nowPage === targetPage) {
          loadedNext = true;
          break;
        }
      }
      await kit.sleep(150);
    }
  }
  if (!loadedNext) throw new Error("The next page of your repositories didn't load.");
  currentPage = targetPage;
}

if (!repos.length) {
  if (!emptyMessageShown()) {
    throw new Error("Your repositories list is empty but GitHub didn't show its empty-results message; the page may not have loaded properly.");
  }
  const result = { count: 0, repos: [] };
  if (total !== undefined) result.pageTotal = total;
  return result;
}

const result = { count: repos.length, repos };
if (total !== undefined) result.pageTotal = total;
const nextAfter = kit.find('nav[aria-label*="agination" i] a[rel="next"], nav[aria-label*="agination" i] a[aria-label="Next Page"]');
const morePages = Boolean(nextAfter && visible(nextAfter) && nextAfter.getAttribute("aria-disabled") !== "true");
if ((total !== undefined && repos.length < total) || morePages) {
  result.note =
    "Showing " + repos.length + (total !== undefined ? " of " + total : "") +
    " repositories (the first " + pagesRead + " page" + (pagesRead === 1 ? "" : "s") +
    "); narrow the query or open GitHub for the rest.";
}
return result;
