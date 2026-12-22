// Opens the new-event editor and fills the fields given. Nothing is saved.
function pad2(number) {
  return String(number).padStart(2, "0");
}

function parseIsoDate(text) {
  const match = String(text || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error("date must be a date like 2026-12-23");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error("date isn't a real date: " + text);
  }
  return { year, month, day };
}

function parseClock(text, label) {
  const match = String(text || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error(label + " must be a time like 09:00");
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error(label + " isn't a real time: " + text);
  return hours * 60 + minutes;
}

function clock24(totalMinutes) {
  return pad2(Math.floor(totalMinutes / 60)) + ":" + pad2(totalMinutes % 60);
}

function displayTime(totalMinutes) {
  const hours24 = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const suffix = hours24 >= 12 ? "pm" : "am";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return hours12 + ":" + pad2(minutes) + suffix;
}

function time24(text) {
  const match = String(text || "").trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (match[3]) {
    const lower = match[3].toLowerCase();
    if (lower === "pm" && hours < 12) hours += 12;
    if (lower === "am" && hours === 12) hours = 0;
  }
  return hours * 60 + minutes;
}

function typeInto(field, text) {
  field.focus();
  if (field.select) field.select();
  else {
    const range = document.createRange();
    range.selectNodeContents(field);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
  document.execCommand("insertText", false, text);
}

function pressTab(field) {
  for (const type of ["keydown", "keyup"]) {
    field.dispatchEvent(new KeyboardEvent(type, { key: "Tab", code: "Tab", keyCode: 9, which: 9, bubbles: true }));
  }
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.blur();
}

function pressEnter(field) {
  for (const type of ["keydown", "keyup"]) {
    field.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
  }
}

try {
  await kit.waitFor("#xTiIn", 20000);
  await kit.waitFor("#xStDaIn", 10000);
} catch (waitingError) {
  if (/403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "")) {
    throw new Error("Google Calendar returned Error 403 (Forbidden): wait a moment and try again.");
  }
  throw new Error("The event editor didn't open: are you signed in to Google Calendar in this window?");
}

const title = String(kit.inputs.title || "").trim();
if (!title) throw new Error("Give the event a title.");
const date = parseIsoDate(kit.inputs.date);
const compactDate = date.year + pad2(date.month) + pad2(date.day);
const typedDate = date.month + "/" + date.day + "/" + date.year;
const startMinutes = parseClock(kit.inputs.start || "09:00", "start");
const endMinutes = kit.inputs.end ? parseClock(kit.inputs.end, "end") : startMinutes + 60;
if (endMinutes <= startMinutes) throw new Error("end must be later than start on the same day.");
if (endMinutes >= 1440) throw new Error("The event must end before midnight; give an end time or an earlier start.");

const filled = [];
const leftForTheUser = [];

const titleField = document.getElementById("xTiIn");
typeInto(titleField, title);
pressTab(titleField);
if (titleField.value.trim() === title) filled.push("title");
else throw new Error("The title didn't stick in the event editor.");

const startDateField = document.getElementById("xStDaIn");
typeInto(startDateField, typedDate);
pressTab(startDateField);
{
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && startDateField.getAttribute("data-date") !== compactDate) await kit.sleep(100);
}
if (startDateField.getAttribute("data-date") !== compactDate) throw new Error("The start date didn't stick in the event editor.");
filled.push("date");

const startTimeField = document.getElementById("xStTiIn");
typeInto(startTimeField, displayTime(startMinutes));
pressTab(startTimeField);
if (time24(startTimeField.value) === startMinutes) filled.push("start");
else throw new Error("The start time didn't stick in the event editor.");

const endDateField = document.getElementById("xEnDaIn");
typeInto(endDateField, typedDate);
pressTab(endDateField);
{
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && endDateField.getAttribute("data-date") !== compactDate) await kit.sleep(100);
}
if (endDateField.getAttribute("data-date") !== compactDate) throw new Error("The end date didn't stick in the event editor.");

const endTimeField = document.getElementById("xEnTiIn");
typeInto(endTimeField, displayTime(endMinutes));
pressTab(endTimeField);
if (time24(endTimeField.value) === endMinutes) filled.push("end");
else throw new Error("The end time didn't stick in the event editor.");

if (kit.inputs.location) {
  const placeField = document.getElementById("c12");
  if (placeField) {
    typeInto(placeField, String(kit.inputs.location));
    pressTab(placeField);
    if (placeField.value.trim() === String(kit.inputs.location).trim()) filled.push("location");
    else leftForTheUser.push("location");
  } else {
    leftForTheUser.push("location");
  }
}

if (kit.inputs.description) {
  const descriptionField = document.querySelector('[role="main"] [aria-label="Description"]');
  if (descriptionField) {
    const wanted = String(kit.inputs.description).replace(/\s+/g, " ").trim();
    const readBack = () => (descriptionField.innerText || descriptionField.textContent || "").replace(/\s+/g, " ").trim();
    const insert = (text) => {
      descriptionField.focus();
      const range = document.createRange();
      range.selectNodeContents(descriptionField);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (text === null) document.execCommand("delete");
      else document.execCommand("insertText", false, text);
    };
    insert(String(kit.inputs.description));
    if (!readBack().includes(wanted.slice(0, 60))) {
      insert(null);
      insert(String(kit.inputs.description));
    }
    if (!readBack().includes(wanted.slice(0, 60))) {
      descriptionField.textContent = String(kit.inputs.description);
      descriptionField.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: String(kit.inputs.description) }));
    }
    if (readBack().includes(wanted.slice(0, 60))) filled.push("description");
    else leftForTheUser.push("description");
  } else {
    leftForTheUser.push("description");
  }
}

if (kit.inputs.guests) {
  const guestField = document.getElementById("c10");
  if (!guestField) {
    leftForTheUser.push("guests");
  } else {
    const addresses = String(kit.inputs.guests)
      .split(/[\s,;]+/)
      .map((address) => address.trim())
      .filter(Boolean);
    const valid = addresses.filter((address) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
    const invalid = addresses.filter((address) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
    const added = [];
    const failed = [];
    for (const address of valid) {
      guestField.focus();
      document.execCommand("insertText", false, address);
      await kit.sleep(400);
      pressEnter(guestField);
      const deadline = Date.now() + 3000;
      let present = false;
      while (Date.now() < deadline) {
        present = kit.findAll('[role="treeitem"][data-email]').some(
          (row) => (row.getAttribute("data-email") || "").toLowerCase() === address.toLowerCase()
        );
        if (present) break;
        await kit.sleep(100);
      }
      if (present) added.push(address);
      else {
        failed.push(address);
        guestField.focus();
        if (guestField.select) guestField.select();
        else guestField.value = "";
      }
    }
    if (added.length) filled.push("guests");
    if (invalid.length) leftForTheUser.push("guests not added (not email addresses): " + invalid.join(", "));
    if (failed.length) leftForTheUser.push("guests not added (Google Calendar didn't turn them into chips): " + failed.join(", "));
  }
}

const result = {
  filled,
  leftForTheUser,
  note:
    "The event editor is open with these fields filled; nothing has been saved and no guest has been emailed. " +
    "Run save-event to save it (Google Calendar may email guests invitations), or close the editor to discard it.",
};
// Google Calendar briefly rate-limits rapid reloads after editing; leave a short pause.
await kit.sleep(3000);
return result;
