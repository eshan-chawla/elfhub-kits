// Lists the saved drafts, newest first.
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

function recipientsOf(row) {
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
  return "";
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

const max = Number(kit.inputs.max) || 50;

let loaded = null;
try {
  await kit.waitFor(ROW, 20000);
  loaded = await kit.loadAll(ROW, { maxItems: max });
} catch (waitingError) {
  const main = kit.find('div[role="main"]');
  if (main && kit.text(main)) return { count: 0, drafts: [], note: "the drafts list looks empty" };
  throw new Error("The Drafts list didn't appear: are you signed in to Gmail in this window?");
}

const seen = new Set();
const drafts = [];
for (const row of conversationRows()) {
  const threadId = threadIdOf(row);
  const key = threadId || kit.text(row);
  if (seen.has(key)) continue;
  seen.add(key);
  drafts.push({
    threadId,
    recipients: recipientsOf(row),
    subject: subjectOf(row),
    snippet: snippetOf(row),
    date: dateOf(row),
    link: threadId ? new URL("#all/" + threadId, location.href).href : "",
  });
  if (drafts.length >= max) break;
}

const result = { count: drafts.length, drafts };
if (!drafts.length) {
  result.note = "the drafts list looks empty";
} else if (loaded && loaded.complete === false && drafts.length < max) {
  result.note = "list may be incomplete: loaded " + drafts.length + (loaded.reason ? " (" + loaded.reason + ")" : "");
}
return result;
