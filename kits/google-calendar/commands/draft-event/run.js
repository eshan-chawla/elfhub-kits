// Opens the new-event editor and fills the fields given. Nothing is saved.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function pad2(number) {
  return String(number).padStart(2, "0");
}

function parseIsoDate(text, label) {
  const match = String(text || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(label + " must be a date like 2026-12-23");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error(label + " isn't a real date: " + text);
  }
  return { year, month, day };
}

function isoOf(date) {
  return date.year + "-" + pad2(date.month) + "-" + pad2(date.day);
}

function addDays(date, days) {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

function compactOf(date) {
  return date.year + pad2(date.month) + pad2(date.day);
}

function typedDateOf(date) {
  return date.month + "/" + date.day + "/" + date.year;
}

function parseClock(text, label) {
  const match = String(text || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error(label + " must be a time like 09:00");
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error(label + " isn't a real time: " + text);
  return hours * 60 + minutes;
}

function displayTime(totalMinutes) {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(wrapped / 60);
  const minutes = wrapped % 60;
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
  if (hours > 23 || minutes > 59) return null;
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

function wallMinutes(date, minutesOfDay) {
  return Date.UTC(date.year, date.month - 1, date.day, Math.floor(minutesOfDay / 60), minutesOfDay % 60) / 60000;
}

function editorDateTime(dateField, timeField) {
  const compact = dateField ? dateField.getAttribute("data-date") || "" : "";
  const match = compact.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return null;
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const clock = timeField ? time24(timeField.value) : null;
  if (clock === null) return null;
  return { date, clock, minutes: wallMinutes(date, clock) };
}

async function commitTime(field, minutesOfDay) {
  typeInto(field, displayTime(minutesOfDay));
  await kit.sleep(150);
  pressEnter(field);
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (time24(field.value) === ((minutesOfDay % 1440) + 1440) % 1440 && field.getAttribute("aria-expanded") === "false") return;
    await kit.sleep(100);
  }
  throw new Error("The " + (field.getAttribute("aria-label") || "time") + " didn't accept " + displayTime(minutesOfDay) + ".");
}

async function commitDate(field, date, label) {
  const wanted = compactOf(date);
  typeInto(field, typedDateOf(date));
  pressTab(field);
  let deadline = Date.now() + 3000;
  while (Date.now() < deadline && field.getAttribute("data-date") !== wanted) await kit.sleep(100);
  if (field.getAttribute("data-date") !== wanted) {
    typeInto(field, typedDateOf(date));
    pressEnter(field);
    deadline = Date.now() + 3000;
    while (Date.now() < deadline && field.getAttribute("data-date") !== wanted) await kit.sleep(100);
  }
  if (field.getAttribute("data-date") !== wanted) throw new Error("The " + label + " date didn't stick in the event editor.");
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
const date = parseIsoDate(kit.inputs.date, "date");
const startMinutes = parseClock(kit.inputs.start || "09:00", "start");
let endMinutes = kit.inputs.end ? parseClock(kit.inputs.end, "end") : startMinutes + 60;
let endDate = kit.inputs["end-date"] ? parseIsoDate(kit.inputs["end-date"], "end-date") : null;
let rolledPastMidnight = false;
if (endDate) {
  if (isoOf(endDate) < isoOf(date)) throw new Error("end-date is before date.");
  if (isoOf(endDate) === isoOf(date) && endMinutes <= startMinutes) {
    throw new Error("end must be later than start when end-date is the same day.");
  }
} else if (endMinutes >= 1440) {
  endMinutes = endMinutes % 1440;
  endDate = addDays(date, 1);
  rolledPastMidnight = true;
} else if (endMinutes <= startMinutes) {
  endDate = addDays(date, 1);
  rolledPastMidnight = true;
} else {
  endDate = date;
}
const desiredStart = wallMinutes(date, startMinutes);
const desiredEnd = wallMinutes(endDate, endMinutes);
if (desiredEnd <= desiredStart) throw new Error("The event must end after it starts.");
const desiredDuration = desiredEnd - desiredStart;

const filled = [];
const leftForTheUser = [];

const titleField = document.getElementById("xTiIn");
const startDateField = document.getElementById("xStDaIn");
const endDateField = document.getElementById("xEnDaIn");
const startTimeField = document.getElementById("xStTiIn");
const endTimeField = document.getElementById("xEnTiIn");
const placeField = document.getElementById("c12");
const descriptionField = document.querySelector('[role="main"] [aria-label="Description"]');

if ((titleField.value || "").trim() !== title) {
  typeInto(titleField, title);
  pressTab(titleField);
}
if ((titleField.value || "").trim() !== title) throw new Error("The title didn't load in the event editor.");

await commitDate(startDateField, date, "start");
await commitDate(endDateField, endDate, "end");
await commitTime(startTimeField, startMinutes);
await commitTime(endTimeField, endMinutes);

const wantedPlace = String(kit.inputs.location || "").trim();
if (wantedPlace) {
  if (!placeField) {
    leftForTheUser.push("location");
  } else {
    typeInto(placeField, wantedPlace);
    pressEnter(placeField);
    await kit.sleep(350);
  }
}

const wantedDescription = String(kit.inputs.description || "").replace(/\s+/g, " ").trim();
if (wantedDescription) {
  if (!descriptionField) {
    leftForTheUser.push("description");
  } else {
    descriptionField.focus();
    const range = document.createRange();
    range.selectNodeContents(descriptionField);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertText", false, String(kit.inputs.description));
    await kit.sleep(350);
  }
}

const addedGuests = [];
const failedGuests = [];
const invalidGuests = [];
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
    for (const address of addresses) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) invalidGuests.push(address);
    }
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
      if (present) addedGuests.push(address);
      else {
        failedGuests.push(address);
        guestField.focus();
        if (guestField.select) guestField.select();
        else guestField.value = "";
      }
    }
  }
}

// Real-state check for the times: move the start time and require the end to shift by the same length.
const beforeProbe = {
  start: editorDateTime(startDateField, startTimeField),
  end: editorDateTime(endDateField, endTimeField),
};
if (!beforeProbe.start || !beforeProbe.end || beforeProbe.start.minutes !== desiredStart || beforeProbe.end.minutes !== desiredEnd) {
  throw new Error("The event editor's times don't match what was asked for.");
}
const probeStartMinutes = startMinutes >= 30 ? startMinutes - 30 : startMinutes + 30;
await commitTime(startTimeField, probeStartMinutes);
await kit.sleep(300);
const probeStart = editorDateTime(startDateField, startTimeField);
const probeEnd = editorDateTime(endDateField, endTimeField);
if (!probeStart || !probeEnd || probeEnd.minutes - probeStart.minutes !== desiredDuration) {
  throw new Error("Google Calendar's editor didn't keep the requested event length; the times weren't accepted.");
}
await commitTime(startTimeField, startMinutes);
await kit.sleep(300);
const finalStart = editorDateTime(startDateField, startTimeField);
const finalEnd = editorDateTime(endDateField, endTimeField);
if (
  !finalStart ||
  !finalEnd ||
  finalStart.minutes !== desiredStart ||
  finalEnd.minutes !== desiredEnd ||
  startDateField.getAttribute("data-date") !== compactOf(date) ||
  endDateField.getAttribute("data-date") !== compactOf(endDate)
) {
  throw new Error("Google Calendar's editor didn't keep the start and end times after restoring them.");
}

filled.push("title");
filled.push("date");
if (isoOf(endDate) !== isoOf(date)) filled.push("end-date");
filled.push("start");
filled.push("end");

if (wantedPlace) {
  const mapsButton = Array.from(document.querySelectorAll('button[aria-label="Preview in Maps"]')).find(visible);
  const placeOk =
    placeField &&
    (placeField.value || "").trim() === wantedPlace &&
    Boolean(mapsButton) &&
    placeField.getAttribute("aria-expanded") === "false";
  if (placeOk) filled.push("location");
  else leftForTheUser.push("location");
}

if (wantedDescription) {
  const got = descriptionField ? (descriptionField.innerText || descriptionField.textContent || "").replace(/\s+/g, " ").trim() : "";
  const descriptionOk =
    descriptionField &&
    got.includes(wantedDescription.slice(0, 80)) &&
    descriptionField.getAttribute("aria-invalid") === "false";
  if (descriptionOk) filled.push("description");
  else leftForTheUser.push("description");
}

if (kit.inputs.guests) {
  if (addedGuests.length) {
    const rows = kit.findAll('[role="treeitem"][data-email]').map((row) => (row.getAttribute("data-email") || "").toLowerCase());
    const missing = addedGuests.filter((address) => !rows.includes(address.toLowerCase()));
    if (missing.length) leftForTheUser.push("guests not kept: " + missing.join(", "));
    else filled.push("guests");
  }
  if (invalidGuests.length) leftForTheUser.push("guests not added (not email addresses): " + invalidGuests.join(", "));
  if (failedGuests.length) leftForTheUser.push("guests not added (Google Calendar didn't turn them into chips): " + failedGuests.join(", "));
}

let note =
  "The event editor is open with these fields filled; nothing has been saved and no guest has been emailed. " +
  "Run save-event to save it (Google Calendar may email guests invitations), or close the editor to discard it.";
if (rolledPastMidnight) {
  note = "The end time is at or before the start, so the event ends on " + isoOf(endDate) + ". " + note;
} else if (isoOf(endDate) !== isoOf(date)) {
  note = "The event ends on " + isoOf(endDate) + ". " + note;
}
return { filled, leftForTheUser, endDate: isoOf(endDate), note };
