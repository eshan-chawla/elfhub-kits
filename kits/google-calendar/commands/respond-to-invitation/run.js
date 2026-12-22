// Answers an invitation from the event's details dialog. The host asks before this runs.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

const response = String(kit.inputs.response || "").toLowerCase();
const buttonId = response === "yes" ? "xRsvpYesBu" : response === "no" ? "xRsvpNoBu" : response === "maybe" ? "xRsvpMaybeBu" : "";
if (!buttonId) throw new Error("Give response as yes, no or maybe.");

try {
  await kit.waitFor("#xDetDlgCloseBu", 20000);
} catch (waitingError) {
  throw new Error("The event's details dialog didn't open: check the event id (it comes from list-events).");
}

const responseButton = document.getElementById(buttonId);
if (!visible(responseButton)) {
  throw new Error("This event isn't an invitation with a response you can send: its dialog has no Yes, No or Maybe buttons. Nothing was sent.");
}
if (responseButton.disabled || responseButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The response button is disabled on this event. Nothing was sent.");
}

function pressedState(button) {
  return (
    button.getAttribute("aria-checked") ||
    button.getAttribute("aria-selected") ||
    button.getAttribute("aria-pressed") ||
    ""
  );
}
const beforeState = pressedState(responseButton);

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

responseButton.click();
await kit.sleep(400);
if (clickVisibleByText(/^this event$/i)) {
  await kit.sleep(300);
  clickVisibleByText(/^(ok|send|save|respond|continue)$/i);
  await kit.sleep(300);
}

let confirmed = false;
const deadline = Date.now() + 10000;
while (Date.now() < deadline) {
  const current = document.getElementById(buttonId);
  if (!visible(current)) {
    confirmed = true;
    break;
  }
  if (pressedState(current) && pressedState(current) !== beforeState) {
    confirmed = true;
    break;
  }
  if (!visible(document.getElementById("xDetDlgCloseBu"))) {
    confirmed = true;
    break;
  }
  await kit.sleep(200);
}

return confirmed
  ? { responded: true, response, eventId: kit.inputs["event-id"] }
  : {
      responded: false,
      response,
      eventId: kit.inputs["event-id"],
      note: "The response button was clicked but Google Calendar didn't show it was recorded: check the event.",
    };
