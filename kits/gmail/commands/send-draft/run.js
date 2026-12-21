// Opens one saved draft from Drafts and sends it. elfhub asks before this runs.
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

function recipientChips(scope) {
  const toField = scope.querySelector('input[aria-label="To recipients"]');
  const listbox = toField ? toField.closest('[role="listbox"]') : null;
  if (!listbox) return [];
  return Array.from(listbox.querySelectorAll(".akl"))
    .map((chip) => (chip.textContent || "").trim())
    .filter(Boolean);
}

const draftId = String(kit.inputs["thread-id"] || "").trim();
if (!draftId) {
  throw new Error("Give the draft's thread id with input thread-id: it comes from list-drafts.");
}

try {
  await kit.waitFor('div[role="main"] tbody tr', 20000);
  await kit.loadAll('div[role="main"] tbody tr', { maxItems: 500 });
} catch (waitingError) {
  throw new Error("The Drafts list didn't appear: are you signed in to Gmail in this window?");
}

const row = conversationRows().find((candidate) => threadIdOf(candidate) === draftId);
if (!row) {
  throw new Error("No draft with that thread id is in the Drafts list: run list-drafts to see the drafts and their ids.");
}

const openTarget = row.querySelector("div.xS") || row.querySelector("span.bog");
if (!openTarget) throw new Error("Couldn't open that draft from its row in Drafts.");
openTarget.click();

let dialog = null;
{
  const deadline = Date.now() + 10000;
  while (!dialog && Date.now() < deadline) {
    dialog =
      kit
        .findAll('div[role="dialog"]')
        .filter(
          (candidate) =>
            visible(candidate) &&
            candidate.querySelector('input[aria-label="To recipients"]') &&
            candidate.querySelector('[role="button"][aria-label^="Send"]')
        )
        .pop() || null;
    if (!dialog) await kit.sleep(200);
  }
}
if (!dialog) throw new Error("The draft didn't open in a compose window.");

// Give Gmail a moment to put the saved draft's recipients in place.
let chips = [];
let typed = "";
{
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    chips = recipientChips(dialog);
    const toField = dialog.querySelector('input[aria-label="To recipients"]');
    typed = toField ? (toField.value || "").trim() : "";
    if (chips.length || typed) break;
    await kit.sleep(200);
  }
}
if (!chips.length && !typed) {
  throw new Error("The draft has no recipient yet: fill one by hand (or with draft-new-message), then send it.");
}

const expected = kit.inputs.to ? String(kit.inputs.to).trim() : "";
if (expected) {
  const addresses = expected
    .split(/[,;]+/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  const haystack = (chips.join(" ") + " " + typed).toLowerCase();
  const missing = addresses.filter((address) => !haystack.includes(address));
  if (missing.length) {
    throw new Error(
      "The draft isn't addressed to " +
        missing.join(", ") +
        ": it's addressed to " +
        (chips.join(", ") || typed) +
        ". Not sending."
    );
  }
}

const sendButton = Array.from(
  dialog.querySelectorAll('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
)
  .filter(visible)
  .pop();
if (!sendButton) throw new Error("The Send button wasn't found in the compose window.");
if (sendButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The draft isn't ready to send yet: Gmail hasn't enabled Send.");
}
sendButton.click();

// Gmail closes the compose window once it has sent the draft.
let sent = false;
while (kit.timeLeft() > 1000) {
  const stillOpen = kit
    .findAll('div[role="dialog"]')
    .some((candidate) => visible(candidate) && candidate.querySelector('[role="button"][aria-label^="Send"]'));
  if (!stillOpen) {
    sent = true;
    break;
  }
  await kit.sleep(200);
}

return sent
  ? { sent: true }
  : { sent: false, note: "Send was clicked but the compose window is still open: check Gmail to see whether it went out." };
