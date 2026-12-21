// Sends the draft open in the compose window. elfhub asks before this runs.
function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

const dialogs = kit.findAll('div[role="dialog"]').filter(
  (dialog) =>
    visible(dialog) && dialog.querySelector('[role="button"][aria-label^="Send"], [role="button"][data-tooltip^="Send"]')
);
const dialog = dialogs[dialogs.length - 1];
if (!dialog) {
  throw new Error(
    "No compose window with a draft is open: run draft-new-message (or draft-forward) first, and keep the window open."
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
  const chips = Array.from(dialog.querySelectorAll("span[email]"))
    .map((span) => span.getAttribute("email") || "")
    .filter(Boolean);
  const toField = dialog.querySelector('textarea[name="to"]');
  const typed = toField ? toField.value || "" : "";
  const addresses = expected
    .split(/[,;]+/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  const missing = addresses.filter(
    (address) =>
      !chips.some((chip) => chip.toLowerCase() === address) && !typed.toLowerCase().includes(address)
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
