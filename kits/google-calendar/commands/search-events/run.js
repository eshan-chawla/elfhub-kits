// Lists what Google Calendar's own search finds for a query.
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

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

function timeFromParts(hour, minute, meridiem) {
  let hours = hour;
  if (meridiem) {
    const lower = meridiem.toLowerCase();
    if (lower === "pm" && hours < 12) hours += 12;
    if (lower === "am" && hours === 12) hours = 0;
  }
  return { hours, minutes: minute };
}

function parseTimeRange(text) {
  const source = String(text || "");
  const withMeridiem = source.match(
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
  );
  if (withMeridiem) {
    let startMeridiem = withMeridiem[3];
    const endMeridiem = withMeridiem[6];
    const startHour = Number(withMeridiem[1]);
    const endHour = Number(withMeridiem[4]);
    if (!startMeridiem) {
      startMeridiem = endMeridiem;
      if (endMeridiem.toLowerCase() === "pm" && startHour > endHour && startHour !== 12) startMeridiem = "am";
    }
    const start = timeFromParts(startHour, withMeridiem[2] ? Number(withMeridiem[2]) : 0, startMeridiem);
    const end = timeFromParts(endHour, withMeridiem[5] ? Number(withMeridiem[5]) : 0, endMeridiem);
    return { start, end };
  }
  const withColons = source.match(
    /\b(\d{1,2}):(\d{2})\s*(am|pm)?\s*[–-]\s*(\d{1,2}):(\d{2})\s*(am|pm)?\b/i
  );
  if (withColons) {
    let startMeridiem = withColons[3];
    const endMeridiem = withColons[6];
    if (!startMeridiem) startMeridiem = endMeridiem;
    const start = timeFromParts(Number(withColons[1]), Number(withColons[2]), startMeridiem);
    const end = timeFromParts(Number(withColons[4]), Number(withColons[5]), endMeridiem);
    return { start, end };
  }
  return null;
}

function parseAriaLabel(label) {
  const result = { place: "", date: null, endDate: null, times: null };
  const text = String(label || "");
  const locationMatch = text.match(
    /(?:^|, )Location: (.+?)(?=, (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(?:[–-]|\b)|$)/
  );
  if (locationMatch) result.place = locationMatch[1].trim();
  const dateMatch = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:\s*[–-]\s*(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{1,2}))?,?\s*(\d{4})?/
  );
  if (dateMatch) {
    const year = dateMatch[5] ? Number(dateMatch[5]) : new Date().getFullYear();
    const startMonth = MONTHS.indexOf(dateMatch[1]) + 1;
    const endMonth = dateMatch[3] ? MONTHS.indexOf(dateMatch[3]) + 1 : startMonth;
    result.date = { year, month: startMonth, day: Number(dateMatch[2]) };
    result.endDate = dateMatch[4]
      ? { year, month: endMonth, day: Number(dateMatch[4]) }
      : result.date;
  }
  result.times = parseTimeRange(text);
  return result;
}

function eventFromRow(row) {
  const button = row.querySelector('[role="button"][data-eventid]');
  if (!button) return null;
  const eventId = button.getAttribute("data-eventid") || "";
  if (!eventId) return null;
  const label = button.getAttribute("aria-label") || "";
  const title = kit.text(button);
  const meta = parseAriaLabel(label);
  const cells = Array.from(row.querySelectorAll('[role="gridcell"]'));
  let timeCellText = "";
  for (const cell of cells) {
    const direct = Array.from(cell.childNodes)
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (direct && (/^all day$/i.test(direct) || parseTimeRange(direct))) {
      timeCellText = direct;
      break;
    }
  }
  const allDay = /^all day\b/i.test(label) || /^all day$/i.test(timeCellText);
  const calendarCell = row.querySelector("[data-text]");
  let calendar = calendarCell ? (calendarCell.getAttribute("data-text") || "").trim() : "";
  if (!calendar) {
    const calendarMatch = label.match(/(?:^|, )Calendar: ([^,]+)/);
    if (calendarMatch) calendar = calendarMatch[1].trim();
  }
  let eventPlace = meta.place;
  if (!eventPlace) {
    const placeElement = row.querySelector('[aria-label^="Location:"]');
    if (placeElement) eventPlace = (placeElement.getAttribute("aria-label") || "").replace(/^Location:\s*/, "").trim();
  }
  const date = meta.date;
  if (!date) return null;
  let start;
  let end;
  if (allDay) {
    start = isoOf(date);
    const lastDay = meta.endDate && meta.endDate.month && isoOf(meta.endDate) > start ? meta.endDate : date;
    end = isoOf(addDays(lastDay, 1));
  } else {
    const times = meta.times || parseTimeRange(timeCellText);
    if (!times) return { unparsed: true };
    start = isoOf(date) + "T" + pad2(times.start.hours) + ":" + pad2(times.start.minutes);
    const endDate = meta.endDate || date;
    end = isoOf(endDate) + "T" + pad2(times.end.hours) + ":" + pad2(times.end.minutes);
  }
  return {
    title,
    start,
    end,
    allDay,
    calendar,
    location: eventPlace,
  };
}

function mainHeadingLabel() {
  const heading = document.querySelector('[role="main"] h1');
  return heading ? (heading.getAttribute("aria-label") || heading.innerText || "") : "";
}

function gridSignature() {
  const rows = Array.from(document.querySelectorAll('[role="main"] [role="grid"] [role="row"]'));
  const ids = [];
  for (const row of rows) {
    const button = row.querySelector('[role="button"][data-eventid]');
    if (button) ids.push(button.getAttribute("data-eventid") || "");
  }
  return mainHeadingLabel() + "|" + ids.length + "|" + ids.slice(0, 3).join(",") + "|" + (ids[ids.length - 1] || "");
}

try {
  await kit.waitFor('[role="main"], [role="main"] h1', 20000);
} catch (waitingError) {
  throw new Error("Google Calendar didn't load: are you signed in to Calendar in this window?");
}
await kit.waitFor('[role="main"] h1', 15000);
let heading = mainHeadingLabel();
if (!/^Search results\./i.test(heading.trim())) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !/^Search results\./i.test(mainHeadingLabel().trim())) await kit.sleep(150);
  heading = mainHeadingLabel();
}
if (!/^Search results\./i.test(heading.trim())) {
  throw new Error("Google Calendar's search results didn't appear: are you signed in to Calendar in this window?");
}
// Google Calendar briefly shows "No events found" before the search finishes: wait for a grid or the empty-result note.
let lastSignature = null;
let stableSince = 0;
let sawNoResults = false;
const deadline = Date.now() + 15000;
while (Date.now() < deadline) {
  const main = document.querySelector('[role="main"]');
  const mainText = main ? main.innerText || "" : "";
  if (/no results found/i.test(mainText)) {
    sawNoResults = true;
    break;
  }
  const grid = document.querySelector('[role="main"] [role="grid"]');
  if (grid) {
    const signature = gridSignature();
    const now = Date.now();
    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = now;
    } else if (now - stableSince >= 600) {
      break;
    }
  }
  await kit.sleep(150);
}
if (sawNoResults || !document.querySelector('[role="main"] [role="grid"]')) {
  const main = document.querySelector('[role="main"]');
  if (sawNoResults || (main && /no results found/i.test(main.innerText || ""))) {
    return { count: 0, events: [], note: "no events matched this search" };
  }
  throw new Error("Google Calendar's search results didn't finish loading.");
}
heading = mainHeadingLabel();

const max = Number(kit.inputs.max) || 100;
const totalMatch = heading.match(/(\d[\d,]*)\s+events?\s+found/i);
const pageTotal = totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : undefined;
const seen = new Set();
const events = [];
let unparsed = 0;
for (const row of kit.findAll('[role="main"] [role="grid"] [role="row"]')) {
  const event = eventFromRow(row);
  if (!event) continue;
  if (event.unparsed) {
    unparsed += 1;
    continue;
  }
  const key = event.title + "|" + event.start + "|" + event.calendar;
  if (seen.has(key)) continue;
  seen.add(key);
  events.push(event);
  if (events.length >= max) break;
}

const result = { count: events.length, events };
if (pageTotal !== undefined) result.pageTotal = pageTotal;
const notes = [];
if (unparsed) notes.push(unparsed + " event(s) couldn't be read because their time wasn't recognised");
if (pageTotal !== undefined && events.length < pageTotal) {
  notes.push("showing " + events.length + " of " + pageTotal + " events: narrow the search or raise max");
}
if (pageTotal === 200 && events.length >= 200) {
  notes.push("Google Calendar's search shows at most 200 results; narrow the search to reach any beyond them");
}
if (events.length) {
  notes.push("search results don't carry an event id that opens in other views: run list-events for an event's date to get its eventId");
}
if (notes.length) result.note = notes.join("; ");
return result;
