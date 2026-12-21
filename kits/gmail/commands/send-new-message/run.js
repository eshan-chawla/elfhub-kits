// Sends the draft open in the compose window. elfhub asks before this runs.
function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

let dialog = null;
{
  const deadline = Date.now() + 3000;
  while (!dialog && Date.now() < deadline) {
    dialog =
      kit.findAll('div[role="dialog"]').filter(
        (candidate) =>
          visible(candidate) &&
          candidate.querySelector('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
      ).pop() || null;
    if (!dialog) await kit.sleep(150);
  }
}
if (!dialog) {
  throw new Error(
    "No compose window with a draft is open: run draft-new-message first, and keep the window open."
  );
}

const sendButton = Array.from(
  dialog.querySelectorAll('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
)
  .filter(visible)
  .pop();
if (!sendButton) throw new Error("The Send button wasn't found in the compose window.");
if (sendButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The draft isn't ready to send yet: it may be missing a recipient.");
}

const expected = kit.inputs.to ? String(kit.inputs.to).trim() : "";
if (expected) {
  const toField = dialog.querySelector('input[aria-label="To recipients"]');
  const listbox = toField ? toField.closest('[role="listbox"]') : null;
  const chips = listbox
    ? Array.from(listbox.querySelectorAll(".akl"))
        .map((chip) => (chip.textContent || "").trim())
        .filter(Boolean)
    : [];
  const typed = toField ? toField.value || "" : "";
  const addresses = expected
    .split(/[,;]+/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  const missing = addresses.filter(
    (address) =>
      !chips.some((chip) => chip.toLowerCase().includes(address)) && !typed.toLowerCase().includes(address)
  );
  if (missing.length) {
    throw new Error(
      "The open draft isn't addressed to " +
        missing.join(", ") +
        ": it's addressed to " +
        (chips.join(", ") || typed || "nobody") +
        ". Not sending."
    );
  }
}

sendButton.click();

// Gmail closes the compose window once it has sent the message.
let sent = false;
while (kit.timeLeft() > 1000) {
  const stillOpen = kit.findAll('div[role="dialog"]').some(
    (candidate) => visible(candidate) && candidate.querySelector('[role="button"][aria-label^="Send"]')
  );
  if (!stillOpen) {
    sent = true;
    break;
  }
  await kit.sleep(200);
}

return sent
  ? { sent: true }
  : { sent: false, note: "Send was clicked but the compose window is still open: check Gmail to see whether it went out." };
