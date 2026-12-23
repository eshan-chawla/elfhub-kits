// Lists the pages and databases shown in Notion's left sidebar, by section.
const requestedLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(requestedLimit) && requestedLimit >= 1 ? Math.floor(requestedLimit) : 200;

function isVisible(element) {
  if (!element) return false;
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.display !== "none";
}

let nav = null;
const navDeadline = Date.now() + 20000;
while (Date.now() < navDeadline) {
  nav = kit.find("nav.notion-sidebar-container") || kit.find("nav");
  if (nav && isVisible(nav)) break;
  nav = null;
  await kit.sleep(200);
}
if (!nav) {
  throw new Error("The Notion sidebar didn't load: are you signed in and is the left sidebar open?");
}

const SECTION_NAMES = ["Favorites", "Teamspaces", "Shared", "Private"];

function findSectionHeader(name) {
  const candidates = Array.from(
    nav.querySelectorAll('[class*="notion-outliner"][class*="header"], [class*="header-container"] [role="button"], [role="button"]')
  ).filter((element) => isVisible(element) && !element.closest('[role="treeitem"]'));
  const lowered = name.toLowerCase();
  const exact = candidates.filter((element) => kit.text(element).toLowerCase() === lowered);
  const preferred = exact.find((element) => {
    const classes = (element.getAttribute("class") || "").split(/\s+/);
    return classes.some((token) => token.includes("notion-outliner") && token.includes("header"));
  });
  return preferred || exact.find((element) => /header|outliner/i.test(element.getAttribute("class") || "")) || null;
}

const loadDeadline = Date.now() + 12000;
let headers = [];
let treeitems = [];
let sawSidebarContent = 0;
let lastTreeitemCount = -1;
let stableSince = 0;
while (Date.now() < loadDeadline) {
  headers = SECTION_NAMES.map((name) => ({ name, header: findSectionHeader(name) })).filter((entry) => entry.header);
  treeitems = Array.from(nav.querySelectorAll('[role="treeitem"]'));
  if (treeitems.length > 0 || headers.length > 0) {
    if (!sawSidebarContent) sawSidebarContent = Date.now();
  }
  if (treeitems.length > 0) {
    if (treeitems.length !== lastTreeitemCount) {
      lastTreeitemCount = treeitems.length;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= 400) {
      break;
    }
  } else if (sawSidebarContent && Date.now() - sawSidebarContent >= 1800) {
    break;
  }
  await kit.sleep(150);
}
headers = SECTION_NAMES.map((name) => ({ name, header: findSectionHeader(name) })).filter((entry) => entry.header);
treeitems = Array.from(nav.querySelectorAll('[role="treeitem"]'));

if (!headers.length && !treeitems.length) {
  throw new Error("Couldn't read Notion's sidebar: no sections or pages were found.");
}

const orderedHeaders = headers
  .slice()
  .sort((a, b) => {
    if (a.header === b.header) return 0;
    return a.header.compareDocumentPosition(b.header) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });

function follows(element, reference) {
  return Boolean(reference.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function pageTypeOf(item) {
  const wrapper = item.parentElement;
  const classes = wrapper ? wrapper.getAttribute("class") || "" : "";
  return /collection_view/i.test(classes) ? "database" : "page";
}

function linkOf(item) {
  const anchor = item.tagName.toLowerCase() === "a" && item.getAttribute("href") ? item : item.querySelector("a[href]") || item.closest("a[href]");
  if (!anchor) return "";
  try {
    return new URL(anchor.getAttribute("href"), location.origin).href;
  } catch (error) {
    return "";
  }
}

const notes = [];
const sections = [];
let collapsedItems = 0;
let totalPages = 0;

for (const name of SECTION_NAMES) {
  const entry = orderedHeaders.find((candidate) => candidate.name === name) || null;
  const pages = [];
  if (!entry) {
    if (name === "Favorites") notes.push("The Favorites section isn't shown in the sidebar");
    sections.push({ name, pages });
    continue;
  }
  const header = entry.header;
  const nextIndex = orderedHeaders.indexOf(entry) + 1;
  const nextHeader = nextIndex < orderedHeaders.length ? orderedHeaders[nextIndex].header : null;
  if (header.getAttribute("aria-expanded") === "false") {
    notes.push("The " + name + " section is collapsed, so its pages are not shown");
  }
  for (const item of treeitems) {
    if (!follows(item, header)) continue;
    if (nextHeader && follows(item, nextHeader)) continue;
    if (item.getAttribute("aria-expanded") === "false") collapsedItems += 1;
    else if (item.querySelector('[role="button"][aria-expanded="false"]')) collapsedItems += 1;
    const title = kit.text(item);
    const link = linkOf(item);
    if (!title && !link) continue;
    pages.push({ title, link, type: pageTypeOf(item) });
  }
  totalPages += pages.length;
  sections.push({ name, pages });
}

if (collapsedItems > 0) {
  notes.push("Nested pages are not expanded (" + collapsedItems + " collapsed sidebar item(s)); their child pages are not included");
}

const result = { count: 0, pageTotal: totalPages, sections };
let remaining = limit;
for (const section of sections) {
  if (remaining <= 0) {
    section.pages = [];
    continue;
  }
  if (section.pages.length > remaining) section.pages = section.pages.slice(0, remaining);
  remaining -= section.pages.length;
  result.count += section.pages.length;
}
if (totalPages === 0) {
  notes.unshift("No pages are shown in the sidebar sections");
}
if (result.count < totalPages) {
  notes.push("showing the first " + result.count + " of " + totalPages + " sidebar pages; raise limit to see more");
}
if (notes.length) result.note = notes.join("; ");
return result;
