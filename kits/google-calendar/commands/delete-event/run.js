// Deletes one event from its details dialog. The host asks before this runs.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

try {
  await kit.waitFor("#xDetDlgCloseBu", 20000);
} catch (waitingError) {
  throw new Error("The event's details dialog didn't open: check the event id (it comes from list-events).");
}

const deleteButton = document.getElementById("xDetDlgDelBu");
if (!visible(deleteButton)) {
  throw new Error("This event has no Delete button in its details dialog: it may be a holiday or from a calendar you can't change. Nothing was deleted.");
}
if (deleteButton.disabled || deleteButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The Delete button is disabled on this event. Nothing was deleted.");
}

function clickVisibleByText(pattern) {
  const candidates = kit.findAll('button, [role="button"], [role="menuitem"], [role="option"], [role="radio"]');
  const match = candidates.find((element) => {
    if (!visible(element)) return false;
    const label = (element.getAttribute("aria-label") || element.innerText || "").replace(/\s+/g, " ").trim();
    return pattern.test(label);
  });
  if (match) {
    match.click();
    return true;
  }
  return false;
}

deleteButton.click();
await kit.sleep(400);
if (clickVisibleByText(/^this event$/i)) {
  await kit.sleep(300);
  clickVisibleByText(/^(delete|ok|confirm)$/i);
  await kit.sleep(300);
} else {
  clickVisibleByText(/^(delete|delete event)$/i);
}

let deleted = false;
const deadline = Date.now() + 12000;
while (Date.now() < deadline) {
  if (!visible(document.getElementById("xDetDlgDelBu")) || !visible(document.getElementById("xDetDlgCloseBu"))) {
    deleted = true;
    break;
  }
  await kit.sleep(200);
}

return deleted
  ? { deleted: true, eventId: kit.inputs["event-id"] }
  : {
      deleted: false,
      eventId: kit.inputs["event-id"],
      note: "Delete was clicked but the event's dialog is still open: check Google Calendar before trying again.",
    };
