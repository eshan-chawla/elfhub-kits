// Selects the given conversations in the inbox and clicks Gmail's Move-to-trash button.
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

const trashButton = kit
  .findAll('[role="button"][aria-label], [role="button"][data-tooltip]')
  .filter((button) => {
    const label = (button.getAttribute("aria-label") || button.getAttribute("data-tooltip") || "").trim();
    return /^(move to trash|delete)$/i.test(label) && visible(button) && button.getAttribute("aria-disabled") !== "true";
  })[0];
if (!trashButton) {
  throw new Error(
    "The Move to trash button isn't available: check that conversations are selected and Gmail's interface language is English."
  );
}
trashButton.click();

// Gmail removes trashed conversations from the inbox list.
let done = false;
while (kit.timeLeft() > 1000) {
  const stillThere = conversationRows().some((row) => selected.includes(threadIdOf(row)));
  if (!stillThere) {
    done = true;
    break;
  }
  await kit.sleep(200);
}

return done
  ? { done: true, trashed: selected, notFound }
  : { done: false, trashed: selected, notFound, note: "Move to trash was clicked but the conversations are still listed: check Gmail." };
