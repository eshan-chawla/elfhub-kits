// Lists the saved drafts, newest first.
const ROW = 'div[role="main"] tbody tr';

function conversationRows() {
  return kit.findAll('div[role="main"] tbody tr').filter((row) => row.querySelector('[role="checkbox"]'));
}

function recipientsOf(row) {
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
    /^#(inbox|search|all|label|starred|snoozed|sent|important|drafts|spam|trash|draft)\//i.test(a.getAttribute("href") || "")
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

let loaded = null;
try {
  await kit.waitFor(ROW, 20000);
  loaded = await kit.loadAll(ROW);
} catch (waitingError) {
  const main = kit.find('div[role="main"]');
  if (main && kit.text(main)) return { count: 0, drafts: [], note: "the drafts list looks empty" };
  throw new Error("The Drafts list didn't appear: are you signed in to Gmail in this window?");
}

const max = Number(kit.inputs.max) || 50;

const seen = new Set();
const drafts = [];
for (const row of conversationRows()) {
  const link = row.querySelector('a[href^="#"]');
  const address = link ? new URL(link.getAttribute("href"), location.origin).href : "";
  const key = address || kit.text(row);
  if (seen.has(key)) continue;
  seen.add(key);
  drafts.push({
    recipients: recipientsOf(row),
    subject: subjectOf(row),
    snippet: snippetOf(row),
    date: dateOf(row),
    link: address,
  });
  if (drafts.length >= max) break;
}

const result = { count: drafts.length, drafts };
if (!drafts.length) {
  result.note = "the drafts list looks empty";
} else if (loaded && loaded.complete === false) {
  result.note = "list may be incomplete: " + loaded.reason;
}
return result;
