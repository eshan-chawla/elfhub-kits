// Answers an invitation from the event's details dialog. The host asks before this runs.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function isForbiddenPage() {
  return /403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "");
}

const response = String(kit.inputs.response || "").toLowerCase();
const buttonId = response === "yes" ? "xRsvpYesBu" : response === "no" ? "xRsvpNoBu" : response === "maybe" ? "xRsvpMaybeBu" : "";
if (!buttonId) throw new Error("Give response as yes, no or maybe.");

{
  const deadline = Date.now() + 20000;
  let opened = false;
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    if (visible(document.getElementById("xDetDlgCloseBu"))) {
      opened = true;
      break;
    }
    await kit.sleep(150);
  }
  if (!opened) {
    throw new Error("The event's details dialog didn't open: check the event id (it comes from list-events).");
  }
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
const originalDialog = responseButton.closest('[role="dialog"]');
const promptSelector = '[role="dialog"], [role="alertdialog"], [role="menu"]';
const preexistingPrompts = new Set(kit.findAll(promptSelector).filter(visible));

function newPrompts() {
  return kit.findAll(promptSelector).filter(
    (element) =>
      visible(element) &&
      !preexistingPrompts.has(element) &&
      element !== originalDialog &&
      !element.contains(responseButton)
  );
}

function labelOf(element) {
  return (element.getAttribute("aria-label") || element.innerText || "").replace(/\s+/g, " ").trim();
}

const clicked = new Set();

function clickInPrompts(prompts, pattern) {
  for (const prompt of prompts) {
    for (const element of Array.from(prompt.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], [role="radio"]'))) {
      if (!visible(element)) continue;
      if (element === responseButton || element.id === "xRsvpYesBu" || element.id === "xRsvpNoBu" || element.id === "xRsvpMaybeBu") continue;
      if (clicked.has(element)) continue;
      if (!pattern.test(labelOf(element))) continue;
      clicked.add(element);
      element.click();
      return true;
    }
  }
  return false;
}

responseButton.click();
let confirmed = false;
let recordedSince = 0;
let unknownPrompt = false;
const deadline = Date.now() + 12000;
while (Date.now() < deadline) {
  const prompts = newPrompts();
  if (prompts.length) {
    recordedSince = 0;
    if (clickInPrompts(prompts, /^this event$/i)) {
      await kit.sleep(250);
      continue;
    }
    if (clickInPrompts(prompts, /^(ok|send|save|respond|confirm|continue)$/i)) {
      await kit.sleep(250);
      continue;
    }
    unknownPrompt = true;
    break;
  }
  const current = document.getElementById(buttonId);
  const state = current ? pressedState(current) : "";
  const recorded =
    !visible(current) ||
    (state && state !== beforeState) ||
    !visible(document.getElementById("xDetDlgCloseBu"));
  if (recorded) {
    if (!recordedSince) recordedSince = Date.now();
    if (Date.now() - recordedSince >= 1500) {
      confirmed = true;
      break;
    }
  } else {
    recordedSince = 0;
  }
  await kit.sleep(150);
}

if (confirmed) return { responded: true, response, eventId: kit.inputs["event-id"] };
return {
  responded: false,
  response,
  eventId: kit.inputs["event-id"],
  note: unknownPrompt
    ? "Google Calendar is showing a confirmation prompt this command doesn't recognise; check the window and finish by hand."
    : "The response button was clicked but Google Calendar didn't show it was recorded: check the event.",
};
