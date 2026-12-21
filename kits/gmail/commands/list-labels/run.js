// Lists the views and labels in Gmail's left menu, with unread counts where Gmail shows them.
await kit.waitFor('div[role="main"]', 20000);

const navigation = kit.find('div[role="navigation"]') || document;
const KNOWN_VIEWS = ["inbox", "starred", "snoozed", "important", "sent", "drafts", "all", "spam", "trash", "chats", "chat"];

const views = [];
const labels = [];
const seen = new Set();

for (const anchor of Array.from(navigation.querySelectorAll("a[href]"))) {
  const href = anchor.getAttribute("href") || "";
  const hashAt = href.indexOf("#");
  if (hashAt < 0) continue;
  const fragment = href.slice(hashAt);
  const text = kit.text(anchor);
  if (!text || seen.has(fragment)) continue;
  seen.add(fragment);
  const view = fragment.slice(1).split("/")[0].toLowerCase();
  if (view !== "label" && !KNOWN_VIEWS.includes(view)) continue;
  const unread = text.match(/(\d[\d,]*)\s*$/);
  const entry = {
    name: text.replace(/\s*\d[\d,]*\s*$/, "").trim(),
    link: new URL(fragment, location.href).href,
  };
  if (!entry.name && view === "label") entry.name = decodeURIComponent(fragment.slice("#label/".length));
  if (unread) entry.unread = Number(unread[1].replace(/,/g, ""));
  if (view === "label") labels.push(entry);
  else views.push(entry);
}

const result = { count: views.length + labels.length, views, labels };
const notes = [];
const more = Array.from(navigation.querySelectorAll('[role="button"], [aria-label]')).find((element) =>
  /^more( labels)?$/i.test(
    (element.getAttribute("aria-label") || element.getAttribute("data-tooltip") || "").trim()
  )
);
if (more) notes.push("some labels may be hidden behind More labels in the left menu");
if (!views.length) {
  notes.push("no views were found in the left menu: Gmail's layout may have changed, or the window is narrow");
}
if (notes.length) result.note = notes.join("; ");
return result;
