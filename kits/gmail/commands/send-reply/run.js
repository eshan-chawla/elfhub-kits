// Sends the reply or forward drafted in the open conversation. elfhub asks before this runs.
function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

const expectedThread = kit.inputs["thread-id"] ? String(kit.inputs["thread-id"]).trim() : "";
if (expectedThread) {
  const threadHolder = kit.find('div[role="main"] [data-legacy-thread-id]');
  const openThread = threadHolder ? threadHolder.getAttribute("data-legacy-thread-id") || "" : "";
  const fromHash = location.hash.split("/").filter(Boolean).pop() || "";
  if (openThread !== expectedThread && fromHash !== expectedThread) {
    throw new Error(
      "The open conversation isn't the one given: the window shows " +
        (openThread || fromHash || "no conversation") +
        ", not " +
        expectedThread +
        ". Not sending."
    );
  }
}

let bodyField = null;
{
  const deadline = Date.now() + 3000;
  while (!bodyField && Date.now() < deadline) {
    bodyField =
      kit
        .findAll('div[role="textbox"][aria-label*="Message Body"]')
        .find((element) => visible(element) && !element.closest('div[role="dialog"]')) || null;
    if (!bodyField) await kit.sleep(150);
  }
}
if (!bodyField) {
  throw new Error("No drafted reply or forward is open: run draft-reply or draft-forward first, and keep the conversation open.");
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
if (!sendButton) throw new Error("The Send button wasn't found under the drafted message.");

sendButton.click();

// The reply box collapses once Gmail has sent the message.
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
