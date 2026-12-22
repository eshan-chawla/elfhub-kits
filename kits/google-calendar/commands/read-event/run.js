// Reads one event's details from its event page.
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pad2(number) {
  return String(number).padStart(2, "0");
}

function dateFromCompact(text) {
  const match = String(text || "").match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function isoOf(date) {
  return date.year + "-" + pad2(date.month) + "-" + pad2(date.day);
}

function addDays(date, days) {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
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
  return pad2(hours) + ":" + pad2(minutes);
}

function normalizeResponse(text) {
  const value = String(text || "").toLowerCase();
  if (/not attending|declined|^no$|not going/.test(value)) return "no";
  if (/attending|accepted|going|^yes$/.test(value)) return "yes";
  if (/maybe|tentative/.test(value)) return "maybe";
  if (/awaiting|invited|needs action|no response/.test(value)) return "awaiting";
  return "unknown";
}

function responseFromText(text) {
  const parts = String(text || "").split(", ").map((part) => part.trim()).filter(Boolean);
  for (const part of parts.slice(1)) {
    if (/not attending|attending|accepted|declined|going|maybe|tentative|awaiting|invited|needs action|no response/i.test(part)) {
      return { response: normalizeResponse(part), rest: parts.slice(1).filter((item) => item !== part) };
    }
  }
  return { response: "unknown", rest: parts.slice(1) };
}

function guestFromRow(row) {
  const email = (row.getAttribute("data-email") || "").trim();
  const label = (row.getAttribute("aria-label") || "").trim();
  const parts = label.split(", ").map((part) => part.trim()).filter(Boolean);
  const name = parts[0] || email;
  const parsed = responseFromText(label);
  let response = parsed.response;
  if (response === "unknown") {
    for (const element of row.querySelectorAll("[aria-label]")) {
      const candidate = element.getAttribute("aria-label") || "";
      if (/not attending|attending|declined|maybe|tentative|awaiting|invited|needs action/i.test(candidate)) {
        response = normalizeResponse(candidate);
        if (response !== "unknown") break;
      }
    }
  }
  const organizer = parts.some((part) => /^organizer$/i.test(part)) || row.id === "xDtlDlgOrg";
  return { name, email, response, organizer };
}

function accountEmail() {
  const button = document.querySelector('a[aria-label^="Google Account:"]');
  if (!button) return "";
  const label = button.getAttribute("aria-label") || "";
  const match = label.match(/\(([^()]+@[^()]+)\)/);
  return match ? match[1].trim().toLowerCase() : "";
}

function findMeetingLink() {
  const domainPattern = /(meet\.google\.com|zoom\.us|teams\.microsoft\.com|webex\.com|whereby\.com|meet\.jit\.si)/i;
  for (const anchor of kit.findAll('[role="main"] a[href]')) {
    const href = anchor.getAttribute("href") || "";
    if (domainPattern.test(href)) {
      try {
        return new URL(href, location.origin).href;
      } catch (error) {
        return href;
      }
    }
  }
  const main = document.querySelector('[role="main"]');
  const match = main ? (main.innerText || "").match(/https?:\/\/[^\s]*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|webex\.com|whereby\.com)[^\s]*/i) : null;
  return match ? match[0] : "";
}

try {
  await kit.waitFor("#xTiIn", 20000);
  await kit.waitFor("#xStDaIn", 10000);
} catch (waitingError) {
  if (/403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "")) {
    throw new Error("Google Calendar returned Error 403 (Forbidden): wait a moment and try again.");
  }
  throw new Error("The event didn't open: check the event id (it comes from list-events).");
}
const cancelButton = document.getElementById("xCancelBu");
if (cancelButton && /cancel event creation/i.test(cancelButton.getAttribute("aria-label") || "")) {
  throw new Error("The event didn't open: check the event id (it comes from list-events).");
}

const titleField = document.getElementById("xTiIn");
const startDateField = document.getElementById("xStDaIn");
const endDateField = document.getElementById("xEnDaIn");
const startTimeField = document.getElementById("xStTiIn");
const endTimeField = document.getElementById("xEnTiIn");
const allDayBox = document.querySelector('input[aria-label="All day"]');
const allDay = Boolean(allDayBox && allDayBox.checked);
const startDate = dateFromCompact(startDateField ? startDateField.getAttribute("data-date") : "");
const endDate = dateFromCompact(endDateField ? endDateField.getAttribute("data-date") : "");
if (!startDate || !endDate) throw new Error("The event's dates couldn't be read from its page.");

let start;
let end;
if (allDay) {
  start = isoOf(startDate);
  end = isoOf(addDays(endDate, 1));
} else {
  const startClock = time24(startTimeField ? startTimeField.value : "");
  const endClock = time24(endTimeField ? endTimeField.value : "");
  if (!startClock || !endClock) throw new Error("The event's times couldn't be read from its page.");
  start = isoOf(startDate) + "T" + startClock;
  end = isoOf(endDate) + "T" + endClock;
}

const placeField = document.getElementById("c12");
const locationText = placeField ? placeField.value.trim() : "";
const descriptionField = document.querySelector('[role="main"] [aria-label="Description"]');
let description = descriptionField ? (descriptionField.innerText || descriptionField.textContent || "").trim() : "";
let descriptionCut = false;
if (description.length > 4000) {
  description = description.slice(0, 4000) + " …";
  descriptionCut = true;
}
const calendarElement = document.querySelector('[role="main"] [aria-label="Calendar"]');
const calendar = kit.text(calendarElement);

const guestsTab = document.getElementById("xGstTab");
if (guestsTab && guestsTab.getAttribute("aria-selected") !== "true") {
  guestsTab.click();
  await kit.sleep(300);
}
const rows = kit.findAll('[role="treeitem"][data-email]');
const guests = [];
let organizer = null;
let yourResponse = "";
const ownEmail = accountEmail();
for (const row of rows) {
  const guest = guestFromRow(row);
  if (guest.email && ownEmail && guest.email.toLowerCase() === ownEmail) yourResponse = guest.response;
  if (guest.organizer) {
    if (!organizer) organizer = { name: guest.name, email: guest.email, response: guest.response };
  } else {
    guests.push({ name: guest.name, email: guest.email, response: guest.response });
  }
}
if (!yourResponse && organizer) yourResponse = organizer.response;

const result = {
  eventId: kit.inputs["event-id"],
  title: titleField ? titleField.value.trim() : "",
  start,
  end,
  allDay,
  calendar,
  location: locationText,
  description,
  guests,
  meetingLink: findMeetingLink(),
  yourResponse,
};
if (organizer) result.organizer = organizer;
if (descriptionCut) result.note = "the description was cut to its first 4,000 characters";
return result;
