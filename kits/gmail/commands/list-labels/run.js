// Lists the views and labels in Gmail's left menu, with unread counts where Gmail shows them.
await kit.waitFor('div[role="main"]', 20000);

const navigation = kit.find('div[role="navigation"]') || document;
const KNOWN_VIEWS = ["inbox", "starred", "snoozed", "important", "sent", "drafts", "all", "spam", "trash", "chats", "chat"];

const views = [];
const labels = [];
const seen = new Set();

for (const anchor of Array.from(navigation.querySelectorAll('a[href^="#"]'))) {
  const href = anchor.getAttribute("href") || "";
  const text = kit.text(anchor);
  if (!text || seen.has(href)) continue;
  seen.add(href);
  const view = href.slice(1).split("/")[0].toLowerCase();
  if (view !== "label" && !KNOWN_VIEWS.includes(view)) continue;
  const unread = text.match(/(\d[\d,]*)\s*$/);
  const entry = {
    name: text.replace(/\s*\d[\d,]*\s*$/, "").trim(),
    link: new URL(href, location.origin).href,
  };
  if (!entry.name && view === "label") entry.name = decodeURIComponent(href.slice("#label/".length));
  if (unread) entry.unread = Number(unread[1].replace(/,/g, ""));
  if (view === "label") labels.push(entry);
  else views.push(entry);
}

const result = { count: views.length + labels.length, views, labels };
const notes = [];
const more = Array.from(navigation.querySelectorAll('[role="button"]')).find(
  (element) =>
    /^(more|show more)$/i.test(
      (element.getAttribute("aria-label") || element.getAttribute("data-tooltip") || "").trim()
    )
);
if (more) notes.push("some labels may be hidden behind More in the left menu");
if (!views.length) {
  notes.push("no views were found in the left menu: Gmail's layout may have changed, or the window is narrow");
}
if (notes.length) result.note = notes.join("; ");
return result;
