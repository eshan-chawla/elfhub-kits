// Sends the reply drafted in the open conversation. elfhub asks before this runs.
function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

const expectedThread = kit.inputs["thread-id"] ? String(kit.inputs["thread-id"]).trim() : "";
const openThread = location.hash.split("/").filter(Boolean).pop() || "";
if (expectedThread && openThread !== expectedThread) {
  throw new Error(
    "The open conversation isn't the one given: the window shows " +
      (openThread || "no conversation") +
      ", not " +
      expectedThread +
      ". Not sending."
  );
}

const bodyField = kit
  .findAll('div[role="textbox"][aria-label*="Message Body"]')
  .find((element) => visible(element) && !element.closest('div[role="dialog"]'));
if (!bodyField) {
  throw new Error("No drafted reply is open: run draft-reply first, and keep the conversation open.");
}
if (!kit.text(bodyField).trim()) {
  throw new Error("The reply box is empty: run draft-reply first.");
}

const sendButton = kit
  .findAll('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
  .filter(
    (button) =>
      visible(button) && !button.closest('div[role="dialog"]') && button.getAttribute("aria-disabled") !== "true"
  )
  .pop();
if (!sendButton) throw new Error("The Send button wasn't found under the drafted reply.");

sendButton.click();

// The reply box collapses once Gmail has sent the reply.
let sent = false;
while (kit.timeLeft() > 1000) {
  const stillThere = kit
    .findAll('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
    .some((button) => visible(button) && !button.closest('div[role="dialog"]'));
  if (!stillThere) {
    sent = true;
    break;
  }
  await kit.sleep(200);
}

return sent
  ? { sent: true }
  : { sent: false, note: "Send was clicked but the reply box is still open: check Gmail to see whether it went out." };
