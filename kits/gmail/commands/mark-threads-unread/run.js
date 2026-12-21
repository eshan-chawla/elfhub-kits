// Selects the given conversations in the inbox and clicks Gmail's Mark-as-unread button.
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

function isUnread(row) {
  if (row.classList.contains("zE")) return true;
  const sender = row.querySelector("span[email]");
  if (!sender) return false;
  const weight = window.getComputedStyle(sender).fontWeight;
  return weight === "bold" || Number(weight) >= 600;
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

// Clear anything already selected, so the button acts only on the conversations asked for.
for (const row of conversationRows()) {
  const box = row.querySelector('[role="checkbox"]');
  if (box && box.getAttribute("aria-checked") !== "false" && !wanted.has(threadIdOf(row))) box.click();
}

const selected = [];
for (const row of conversationRows()) {
  const id = threadIdOf(row);
  if (!wanted.has(id)) continue;
  const box = row.querySelector('[role="checkbox"]');
  if (!box) continue;
  if (box.getAttribute("aria-checked") === "false") box.click();
  if (box.getAttribute("aria-checked") !== "false") selected.push(id);
}

const notFound = Array.from(wanted).filter((id) => !selected.includes(id));
if (!selected.length) {
  throw new Error(
    "None of those conversations are in the inbox list. Use ids from list-inbox, and run it again if the list has moved on."
  );
}

const markUnreadButton = kit
  .findAll('[role="button"][aria-label], [role="button"][data-tooltip]')
  .filter((button) => {
    const label = (button.getAttribute("aria-label") || button.getAttribute("data-tooltip") || "").trim();
    return /^mark as unread$/i.test(label) && visible(button) && button.getAttribute("aria-disabled") !== "true";
  })[0];
if (!markUnreadButton) {
  throw new Error(
    "The Mark as unread button isn't available: it appears only when read conversations are selected. " +
      "Check the ids are from list-inbox and Gmail's interface language is English."
  );
}
markUnreadButton.click();

// The conversations stay in the list and become unread (bold) again.
let done = false;
while (kit.timeLeft() > 1000) {
  const readLeft = conversationRows().some((row) => selected.includes(threadIdOf(row)) && !isUnread(row));
  if (!readLeft) {
    done = true;
    break;
  }
  await kit.sleep(200);
}

return done
  ? { done: true, markedUnread: selected, notFound }
  : { done: false, markedUnread: selected, notFound, note: "Mark as unread was clicked but the conversations still look read: check Gmail." };
