// Lists the conversations in the inbox, newest first, with the thread ids the other commands take.
const ROW = 'div[role="main"] tbody tr';

function conversationRows() {
  return kit.findAll('div[role="main"] tbody tr').filter((row) => row.querySelector('[role="checkbox"]'));
}

function threadIdOf(row) {
  const legacy = row.getAttribute("data-legacy-thread-id");
  if (legacy) return legacy;
  const link = Array.from(row.querySelectorAll('a[href^="#"]')).find((a) =>
    /^#(inbox|search|all|label|starred|snoozed|sent|important|drafts|spam|trash)\//i.test(a.getAttribute("href") || "")
  );
  return link ? link.getAttribute("href").split("/").filter(Boolean).pop() || "" : "";
}

function namesOf(row) {
  const names = Array.from(row.querySelectorAll("span[email]"))
    .map((span) => (span.textContent || "").trim())
    .filter(Boolean);
  if (names.length) return names;
  const first = row.querySelector("td span");
  return first && kit.text(first) ? [kit.text(first)] : [];
}

function subjectOf(row) {
  const subject = row.querySelector("span.bog");
  if (subject) return kit.text(subject);
  const link = Array.from(row.querySelectorAll('a[href^="#"]')).find((a) =>
    /^#(inbox|search|all|label|starred|snoozed|sent|important|drafts|spam|trash)\//i.test(a.getAttribute("href") || "")
  );
  return link ? kit.text(link) : "";
}

function snippetOf(row) {
  const snippet = row.querySelector(".y2");
  return snippet ? kit.text(snippet) : "";
}

function dateOf(row) {
  const dated = Array.from(row.querySelectorAll("span[title]")).find((span) =>
    /\d/.test(span.getAttribute("title") || "")
  );
  if (dated) return (dated.getAttribute("title") || "").trim();
  const cell = row.querySelector("td.xW, span.xW");
  return cell ? kit.text(cell) : "";
}

function hasAttachments(row) {
  return Boolean(row.querySelector('[aria-label*="ttachment"], .yf'));
}

function isUnread(row) {
  if (row.classList.contains("zE")) return true;
  const sender = row.querySelector("span[email]");
  if (!sender) return false;
  const weight = window.getComputedStyle(sender).fontWeight;
  return weight === "bold" || Number(weight) >= 600;
}

let loaded = null;
try {
  await kit.waitFor(ROW, 20000);
  loaded = await kit.loadAll(ROW);
} catch (waitingError) {
  const main = kit.find('div[role="main"]');
  if (main && kit.text(main)) return { count: 0, threads: [], note: "the inbox list looks empty" };
  throw new Error("The inbox didn't appear: are you signed in to Gmail in this window?");
}

const unreadOnly = kit.inputs["unread-only"] === true;
const max = Number(kit.inputs.max) || 50;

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
    link: threadId ? new URL("#all/" + threadId, location.origin).href : "",
  });
  if (threads.length >= max) break;
}

const result = { count: threads.length, threads };
if (loaded && loaded.complete === false) {
  result.note = "list may be incomplete: " + loaded.reason;
}
return result;
