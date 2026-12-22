// Saves the event editor left open by draft-event. The host asks before this runs.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

const saveButton = document.getElementById("xSaveBu");
const titleField = document.getElementById("xTiIn");
if (!visible(saveButton) || !visible(titleField)) {
  throw new Error("No event editor is open: run draft-event first, and keep the editor open.");
}

const expectedTitle = kit.inputs.title === undefined ? "" : String(kit.inputs.title).trim();
if (expectedTitle) {
  const currentTitle = (titleField.value || "").trim();
  if (currentTitle !== expectedTitle) {
    throw new Error("The open draft's title doesn't match the title input. Not saving.");
  }
}
if (saveButton.disabled || saveButton.getAttribute("aria-disabled") === "true") {
  throw new Error("Save is disabled in the open editor: the draft isn't ready to save.");
}

const guestRows = kit.findAll('[role="treeitem"][data-email]').filter((row) => row.id !== "xDtlDlgOrg");
const hadGuests = guestRows.length > 0;
const allDayBox = document.querySelector('input[aria-label="All day"]');
const allDay = Boolean(allDayBox && allDayBox.checked);
const startDateField = document.getElementById("xStDaIn");
const endDateField = document.getElementById("xEnDaIn");
const startTimeField = document.getElementById("xStTiIn");
const endTimeField = document.getElementById("xEnTiIn");
function shownDateTime(dateField, timeField) {
  const dateText = dateField ? (dateField.value || "").trim() : "";
  const timeText = timeField ? (timeField.value || "").trim() : "";
  if (allDay) return dateText;
  return (dateText + " " + timeText).trim();
}
const shown = {
  title: (titleField.value || "").trim(),
  start: shownDateTime(startDateField, startTimeField),
  end: shownDateTime(endDateField, endTimeField),
};

saveButton.click();

function editorStillOpen() {
  const button = document.getElementById("xSaveBu");
  const field = document.getElementById("xTiIn");
  return visible(button) && visible(field);
}

function clickSendInPrompt() {
  for (const dialog of kit.findAll('[role="dialog"], [role="alertdialog"]')) {
    if (!visible(dialog)) continue;
    const buttons = Array.from(dialog.querySelectorAll('button, [role="button"]')).filter(visible);
    const sendButton = buttons.find((button) => {
      const label = (button.getAttribute("aria-label") || button.innerText || "").replace(/\s+/g, " ").trim();
      return /^(send|send anyway|send invitations?|yes,? send)$/i.test(label);
    });
    if (sendButton) {
      sendButton.click();
      return true;
    }
  }
  return false;
}

let saved = false;
const deadline = Date.now() + 15000;
while (Date.now() < deadline) {
  if (!editorStillOpen()) {
    saved = true;
    break;
  }
  clickSendInPrompt();
  await kit.sleep(200);
}

if (saved) {
  const result = { saved: true, hadGuests, title: shown.title, start: shown.start, end: shown.end };
  if (hadGuests) result.note = "Google Calendar may have emailed the guests an invitation.";
  return result;
}
return {
  saved: false,
  hadGuests,
  title: shown.title,
  start: shown.start,
  end: shown.end,
  note: "Save was clicked but the editor is still open: check Google Calendar before trying again.",
};
