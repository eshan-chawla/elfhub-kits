// Stars the given conversations in the inbox, leaving already-starred ones alone.
const ROW = 'div[role="main"] tbody tr';

function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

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

function starLabel(row) {
  const star = Array.from(row.querySelectorAll('[role="button"]')).find(
    (button) => /starred/i.test(button.getAttribute("aria-label") || "") && visible(button)
  );
  return star ? (star.getAttribute("aria-label") || "").trim() : "";
}

const wanted = new Set(String(kit.inputs["thread-ids"] || "").split(/[\s,]+/).filter(Boolean));
if (!wanted.size) {
  throw new Error("Give the thread ids with input thread-ids: one or more, from list-inbox, separated by spaces or commas.");
}

try {
  await kit.waitFor(ROW, 20000);
  await kit.loadAll(ROW);
} catch (waitingError) {
  throw new Error("The inbox didn't appear: are you signed in to Gmail in this window?");
}

const starred = [];
const alreadyStarred = [];
for (const row of conversationRows()) {
  const id = threadIdOf(row);
  if (!wanted.has(id)) continue;
  const label = starLabel(row);
  if (!label) continue;
  if (/^not starred$/i.test(label)) {
    const star = Array.from(row.querySelectorAll('[role="button"]')).find(
      (button) => /starred/i.test(button.getAttribute("aria-label") || "") && visible(button)
    );
    star.click();
    starred.push(id);
  } else {
    alreadyStarred.push(id);
  }
}

const notFound = Array.from(wanted).filter((id) => !starred.includes(id) && !alreadyStarred.includes(id));
if (!starred.length && !alreadyStarred.length) {
  throw new Error(
    "None of those conversations are in the inbox list with a star control. Use ids from list-inbox, and run it again if the list has moved on."
  );
}

let done = false;
while (kit.timeLeft() > 1000) {
  const pending = conversationRows().some(
    (row) => starred.includes(threadIdOf(row)) && /^not starred$/i.test(starLabel(row))
  );
  if (!pending) {
    done = true;
    break;
  }
  await kit.sleep(200);
}

const result = { count: starred.length + alreadyStarred.length, starred, alreadyStarred, notFound };
if (!done) result.note = "The stars were clicked but may not have stuck: check Gmail.";
return result;
