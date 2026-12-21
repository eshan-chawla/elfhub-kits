// Lists the conversations in the inbox, newest first, with the thread ids the other commands take.
const ROW = 'div[role="main"] tbody tr';

function conversationRows() {
  return kit.findAll('div[role="main"] tbody tr').filter((row) => row.querySelector('[role="checkbox"]'));
}

function threadIdOf(row) {
  const holder = row.querySelector("[data-legacy-thread-id]");
  if (holder) return holder.getAttribute("data-legacy-thread-id") || "";
  const newer = row.querySelector("[data-thread-id]");
  if (newer) return (newer.getAttribute("data-thread-id") || "").replace(/^#thread-f:/, "");
  return "";
}

function namesOf(row) {
  const spans = Array.from(row.querySelectorAll("span[email]"));
  const visibleSpans = spans.filter((span) => span.offsetParent);
  const picked = visibleSpans.length ? visibleSpans : spans;
  const names = [];
  const seenEmails = new Set();
  for (const span of picked) {
    const email = (span.getAttribute("email") || "").toLowerCase();
    const name = (span.textContent || "").trim() || email;
    const key = email || name;
    if (!name || seenEmails.has(key)) continue;
    seenEmails.add(key);
    names.push(name);
  }
  return names;
}

function subjectOf(row) {
  const subject = row.querySelector("span.bog");
  if (subject) return kit.text(subject);
  const link = row.querySelector("div.xS");
  return link ? kit.text(link).split(" - ")[0].trim() : "";
}

function snippetOf(row) {
  const snippet = row.querySelector(".y2");
  return snippet ? kit.text(snippet) : "";
}

function dateOf(row) {
  const dated = row.querySelector("td.xW span[title]") || row.querySelector("span[title]");
  if (dated) return (dated.getAttribute("title") || "").trim();
  const cell = row.querySelector("td.xW");
  return cell ? kit.text(cell) : "";
}

function hasAttachments(row) {
  const cell = row.querySelector("td.yf");
  if (cell && cell.querySelector("img, span, div, a")) return true;
  return Boolean(row.querySelector('[aria-label*="ttachment"]'));
}

function isUnread(row) {
  if (row.classList.contains("zE")) return true;
  const sender = row.querySelector("span[email]");
  if (!sender) return false;
  const weight = window.getComputedStyle(sender).fontWeight;
  return weight === "bold" || Number(weight) >= 600;
}

const unreadOnly = kit.inputs["unread-only"] === true;
const max = Number(kit.inputs.max) || 50;

let loaded = null;
try {
  await kit.waitFor(ROW, 20000);
  loaded = await kit.loadAll(ROW, { maxItems: max });
} catch (waitingError) {
  const main = kit.find('div[role="main"]');
  if (main && kit.text(main)) return { count: 0, threads: [], note: "the inbox list looks empty" };
  throw new Error("The inbox didn't appear: are you signed in to Gmail in this window?");
}

const seen = new Set();
const threads = [];
for (const row of conversationRows()) {
  const unread = isUnread(row);
  if (unreadOnly && !unread) continue;
  const threadId = threadIdOf(row);
  const key = threadId || kit.text(row);
  if (seen.has(key)) continue;
  seen.add(key);
  threads.push({
    threadId,
    unread,
    senders: namesOf(row),
    subject: subjectOf(row),
    snippet: snippetOf(row),
    date: dateOf(row),
    attachments: hasAttachments(row),
    link: threadId ? new URL("#all/" + threadId, location.href).href : "",
  });
  if (threads.length >= max) break;
}

const result = { count: threads.length, threads };
const totalMatch = kit.text(kit.find('[aria-label="Show more messages"]')).match(/\bof\s+([\d,]+)/i);
if (totalMatch) result.pageTotal = Number(totalMatch[1].replace(/,/g, ""));
const olderPage = kit
  .findAll('[aria-label="Older"]')
  .some(
    (button) =>
      Boolean(button.offsetParent || button.getClientRects().length) &&
      button.getAttribute("aria-disabled") !== "true"
  );
if (threads.length < max && (olderPage || (result.pageTotal && result.pageTotal > threads.length))) {
  result.note =
    "this is the newest page Gmail shows (up to 50 at a time)" +
    (result.pageTotal ? " of " + result.pageTotal + " conversations" : "") +
    "; use search-messages (from:, after:, before:, label:) to reach older mail";
} else if (loaded && loaded.complete === false && threads.length < max) {
  result.note = "list may be incomplete: loaded " + threads.length + (loaded.reason ? " (" + loaded.reason + ")" : "");
}
return result;
