// Removes the star from the given conversations in the inbox, leaving unstarred ones alone.
const ROW = 'div[role="main"] tbody tr';

function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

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

function starButton(row) {
  return (
    Array.from(row.querySelectorAll('[role="button"]')).find(
      (button) => /starred/i.test(button.getAttribute("aria-label") || "") && visible(button)
    ) || null
  );
}

function starLabel(row) {
  const star = starButton(row);
  return star ? (star.getAttribute("aria-label") || "").trim() : "";
}

const wanted = new Set(String(kit.inputs["thread-ids"] || "").split(/[\s,]+/).filter(Boolean));
if (!wanted.size) {
  throw new Error("Give the thread ids with input thread-ids: one or more, from list-inbox or list-starred, separated by spaces or commas.");
}

try {
  await kit.waitFor(ROW, 20000);
  await kit.loadAll(ROW);
} catch (waitingError) {
  throw new Error("The inbox didn't appear: are you signed in to Gmail in this window?");
}

const unstarred = [];
const alreadyUnstarred = [];
for (const row of conversationRows()) {
  const id = threadIdOf(row);
  if (!wanted.has(id)) continue;
  const label = starLabel(row);
  if (!label) continue;
  if (/^starred$/i.test(label)) {
    starButton(row).click();
    unstarred.push(id);
  } else {
    alreadyUnstarred.push(id);
  }
}

const notFound = Array.from(wanted).filter((id) => !unstarred.includes(id) && !alreadyUnstarred.includes(id));
if (!unstarred.length && !alreadyUnstarred.length) {
  throw new Error(
    "None of those conversations are in the inbox list with a star control. Use ids from list-inbox or list-starred, and run it again if the list has moved on."
  );
}

let done = false;
while (kit.timeLeft() > 1000) {
  const pending = conversationRows().some(
    (row) => unstarred.includes(threadIdOf(row)) && /^starred$/i.test(starLabel(row))
  );
  if (!pending) {
    done = true;
    break;
  }
  await kit.sleep(200);
}

const result = { count: unstarred.length, unstarred, alreadyUnstarred, notFound };
if (!done) result.note = "The stars were clicked but may not have come off: check Gmail.";
return result;
