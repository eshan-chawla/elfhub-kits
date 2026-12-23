// Lists notifications from the list page only; never clicks a notification link.
const query = String(kit.inputs.query ?? "is:unread").trim();
const after = String(kit.inputs.after || "").trim();
const ITEM = "li.notifications-list-item";

function normalize(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}
function emptyMessage() {
  const element = kit.find(".js-notifications-blankslate .blankslate-description, .blankslate-container .blankslate-description");
  return element ? kit.text(element) : "";
}

let loaded = false;
const waitDeadline = Date.now() + 20000;
while (Date.now() < waitDeadline) {
  if (document.readyState === "complete" && (kit.findAll(ITEM).length > 0 || emptyMessage())) {
    loaded = true;
    break;
  }
  await kit.sleep(200);
}
if (!loaded) {
  throw new Error("The notifications list didn't load: check that you're signed in to GitHub in this window.");
}

const items = kit.findAll(ITEM);
if (!items.length) {
  const message = emptyMessage();
  if (!message) {
    throw new Error("The notifications list is empty but GitHub didn't show its empty-state message; the page may not have loaded properly.");
  }
  return { count: 0, notifications: [], note: message };
}

function repositoryAndType(linkUrl) {
  const parsed = new URL(linkUrl);
  const parts = parsed.pathname.split("/").filter(Boolean);
  const repository = parts.length >= 2
    ? decodeURIComponent(parts[0]) + "/" + decodeURIComponent(parts[1])
    : "";
  let type = "other";
  if (/\/pull\//.test(parsed.pathname)) type = "pull_request";
  else if (/\/issues\//.test(parsed.pathname)) type = "issue";
  else if (/\/discussions\//.test(parsed.pathname)) type = "discussion";
  else if (/\/commit\//.test(parsed.pathname)) type = "commit";
  else if (/\/releases?\//.test(parsed.pathname)) type = "release";
  return { repository, type };
}

const notifications = [];
const seen = new Set();
for (const li of items) {
  const link = li.querySelector("a.notification-list-item-link");
  if (!link) continue;
  const href = link.getAttribute("href") || "";
  const linkUrl = new URL(href, location.origin).href;
  if (seen.has(linkUrl)) continue;
  seen.add(linkUrl);
  const titleElement = li.querySelector("p.markdown-title");
  const timeElement = li.querySelector("relative-time");
  const info = repositoryAndType(linkUrl);
  notifications.push({
    title: kit.text(titleElement),
    repository: info.repository,
    type: info.type,
    unread: li.classList.contains("notification-unread"),
    updated: timeElement
      ? (timeElement.getAttribute("title") || timeElement.getAttribute("datetime") || kit.text(timeElement))
      : "",
    link: linkUrl,
  });
}

const result = { count: notifications.length, notifications };
const isUnreadQuery = normalize(query).toLowerCase() === "is:unread";
if (isUnreadQuery) {
  const inboxLink = kit.findAll("nav a").find((anchor) => /^Inbox\b/i.test(kit.text(anchor)));
  if (inboxLink) {
    const count = kit.text(inboxLink).match(/([\d,]+)/);
    if (count) result.pageTotal = Number(count[1].replace(/,/g, ""));
  }
}

const nextLink = Array.from(kit.findAll("a[href]")).find((anchor) =>
  /^Next$/i.test(kit.text(anchor)) && /[?&]after=/.test(anchor.getAttribute("href") || "")
);
if (nextLink) {
  const nextUrl = new URL(nextLink.getAttribute("href") || "", location.origin);
  const cursor = nextUrl.searchParams.get("after") || "";
  if (cursor) {
    result.nextCursor = cursor;
    const total = result.pageTotal;
    result.note =
      "Showing " + notifications.length + (total !== undefined ? " of " + total : "") +
      " notifications; more exist on the next page — run again with after=" + cursor + ".";
  }
}
return result;
