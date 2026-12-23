// Deletes one event from its details dialog. The host asks before this runs.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function isForbiddenPage() {
  return /403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "");
}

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

const deleteButton = document.getElementById("xDetDlgDelBu");
if (!visible(deleteButton)) {
  throw new Error("This event has no Delete button in its details dialog: it may be a holiday or from a calendar you can't change. Nothing was deleted.");
}
if (deleteButton.disabled || deleteButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The Delete button is disabled on this event. Nothing was deleted.");
}

const originalDialog = deleteButton.closest('[role="dialog"]');
const promptSelector = '[role="dialog"], [role="alertdialog"], [role="menu"]';
const preexistingPrompts = new Set(kit.findAll(promptSelector).filter(visible));

function newPrompts() {
  return kit.findAll(promptSelector).filter(
    (element) =>
      visible(element) &&
      !preexistingPrompts.has(element) &&
      element !== originalDialog &&
      !element.contains(deleteButton)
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
      if (element === deleteButton || element.id === "xDetDlgDelBu") continue;
      if (clicked.has(element)) continue;
      if (!pattern.test(labelOf(element))) continue;
      clicked.add(element);
      element.click();
      return true;
    }
  }
  return false;
}

deleteButton.click();
let deleted = false;
let closedSince = 0;
let unknownPrompt = false;
const deadline = Date.now() + 15000;
while (Date.now() < deadline) {
  const prompts = newPrompts();
  if (prompts.length) {
    closedSince = 0;
    if (clickInPrompts(prompts, /^this event$/i)) {
      await kit.sleep(250);
      continue;
    }
    if (clickInPrompts(prompts, /^(send|send cancellation|send anyway|yes,? send)$/i)) {
      await kit.sleep(250);
      continue;
    }
    if (clickInPrompts(prompts, /^(delete|delete event|confirm|ok)$/i)) {
      await kit.sleep(250);
      continue;
    }
    unknownPrompt = true;
    break;
  }
  const dialogClosed = !visible(document.getElementById("xDetDlgCloseBu")) && !visible(document.getElementById("xDetDlgDelBu"));
  if (dialogClosed) {
    if (!closedSince) closedSince = Date.now();
    if (Date.now() - closedSince >= 1500) {
      deleted = true;
      break;
    }
  } else {
    closedSince = 0;
  }
  await kit.sleep(150);
}

if (deleted) return { deleted: true, eventId: kit.inputs["event-id"] };
return {
  deleted: false,
  eventId: kit.inputs["event-id"],
  note: unknownPrompt
    ? "Google Calendar is showing a confirmation prompt this command doesn't recognise; check the window and finish by hand."
    : "Delete was clicked but Google Calendar didn't confirm the deletion: check the event before trying again.",
};
