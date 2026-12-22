// Shared parsing helpers (kept identical in list-events, search-events and find-free-time).
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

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

function weekdayOf(date) {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function weekdayName(date) {
  return WEEKDAYS[weekdayOf(date)];
}

function humanDate(date) {
  return weekdayName(date) + ", " + MONTHS[date.month - 1] + " " + date.day + ", " + date.year;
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
  const source = String(text || "").replace(/\s+/g, " ").trim();
  const match = source.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  const startHourRaw = Number(match[1]);
  const startMinute = match[2] !== undefined ? Number(match[2]) : 0;
  let startMeridiem = match[3] ? match[3].toLowerCase() : null;
  const endHourRaw = Number(match[4]);
  const endMinute = match[5] !== undefined ? Number(match[5]) : 0;
  let endMeridiem = match[6] ? match[6].toLowerCase() : null;
  if (startMinute > 59 || endMinute > 59) return null;
  if (!startMeridiem && !endMeridiem) {
    if (startHourRaw > 23 || endHourRaw > 23) return null;
  } else {
    if (startHourRaw < 1 || startHourRaw > 12 || endHourRaw < 1 || endHourRaw > 12) return null;
    if (!startMeridiem && endMeridiem) {
      startMeridiem = endMeridiem;
      if (endMeridiem === "pm") {
        if (startHourRaw === 12) startMeridiem = "pm";
        else if (endHourRaw === 12 || startHourRaw > endHourRaw) startMeridiem = "am";
      } else if (endMeridiem === "am") {
        if (startHourRaw === 12) startMeridiem = "am";
        else if (startHourRaw > endHourRaw) startMeridiem = "pm";
      }
    } else if (startMeridiem && !endMeridiem) {
      endMeridiem = startMeridiem;
      if (startMeridiem === "pm") {
        if (endHourRaw === 12) endMeridiem = "pm";
        else if (endHourRaw < startHourRaw) endMeridiem = "am";
      } else if (startMeridiem === "am") {
        if (endHourRaw === 12) endMeridiem = "pm";
        else if (endHourRaw < startHourRaw) endMeridiem = "pm";
      }
    }
  }
  const start = timeFromParts(startHourRaw, startMinute, startMeridiem);
  const end = timeFromParts(endHourRaw, endMinute, endMeridiem);
  if (start.hours > 23 || end.hours > 23) return null;
  return { start, end };
}

function parseTimeCellText(text) {
  const trimmed = String(text || "").replace(/\s+/g, " ").trim();
  if (/^all day$/i.test(trimmed)) return { allDay: true, times: null };
  if (!trimmed) return null;
  const times = parseTimeRange(trimmed);
  if (!times) return null;
  return { allDay: false, times };
}

function splitLabelAfterTitle(label, title) {
  let text = String(label || "").replace(/\s+/g, " ").trim();
  let allDayPrefix = false;
  if (/^all day,\s*/i.test(text)) {
    allDayPrefix = true;
    text = text.replace(/^all day,\s*/i, "");
  }
  const cleanTitle = String(title || "").replace(/\s+/g, " ").trim();
  let titleRemoved = false;
  if (cleanTitle && text.startsWith(cleanTitle)) {
    text = text.slice(cleanTitle.length).replace(/^,\s*/, "");
    titleRemoved = true;
  } else if (cleanTitle) {
    const calendarIndex = text.indexOf("Calendar: ");
    if (calendarIndex >= 0) text = text.slice(calendarIndex);
  }
  return { text, allDayPrefix, titleRemoved };
}

function calendarFromRemainder(text) {
  const match = String(text || "").match(
    /Calendar: (.*?)(?=, Location: |, (?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:[-–—]|\b)|$)/
  );
  return match ? match[1].trim() : "";
}

function parseMetaFromRemainder(text) {
  const result = { place: "", date: null, endDate: null, times: null };
  const source = String(text || "");
  const calendarIndex = source.indexOf("Calendar: ");
  if (calendarIndex >= 0) {
    const beforeCalendar = source.slice(0, calendarIndex).replace(/^[,\s]+|[,\s]+$/g, "").trim();
    if (beforeCalendar) {
      const parsedTimes = parseTimeRange(beforeCalendar);
      if (parsedTimes) result.times = parsedTimes;
    }
  }
  const locationMatch = source.match(
    /(?:^|, )Location: (.+?)(?=, (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(?:[-–—]|\b)|$)/
  );
  if (locationMatch) result.place = locationMatch[1].trim();
  const dateMatch = source.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:\s*[-–—]\s*(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{1,2}))?,?\s*(\d{4})\s*$/
  );
  if (dateMatch) {
    const year = Number(dateMatch[5]);
    const startMonth = MONTHS.indexOf(dateMatch[1]) + 1;
    const endMonth = dateMatch[3] ? MONTHS.indexOf(dateMatch[3]) + 1 : startMonth;
    result.date = { year, month: startMonth, day: Number(dateMatch[2]) };
    result.endDate = dateMatch[4]
      ? { year, month: endMonth, day: Number(dateMatch[4]) }
      : result.date;
  }
  return result;
}

function parseDateFromCell(text) {
  const match = String(text || "").match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,?\s*(\d{4}))?/
  );
  if (!match) return null;
  const year = match[3] ? Number(match[3]) : new Date().getFullYear();
  return { year, month: MONTHS.indexOf(match[1]) + 1, day: Number(match[2]) };
}

function parseEventFields(input) {
  const title = String(input.title || "").trim();
  const label = String(input.label || "");
  const split = splitLabelAfterTitle(label, title);
  const meta = parseMetaFromRemainder(split.text);
  const timeCell = parseTimeCellText(input.timeCellText);
  const allDay = timeCell ? timeCell.allDay : split.allDayPrefix;
  const calendar = String(input.calendarCellText || "").trim() || calendarFromRemainder(split.text);
  const date = meta.date || parseDateFromCell(input.dateCellText);
  if (allDay) {
    if (!date) return { unparsed: true, date: null };
    const start = isoOf(date);
    const lastDay = meta.endDate && isoOf(meta.endDate) > start ? meta.endDate : date;
    return { title, allDay: true, start, end: isoOf(addDays(lastDay, 1)), calendar, location: meta.place };
  }
  let times = null;
  if (timeCell && !timeCell.allDay) times = timeCell.times;
  if (!times && split.titleRemoved && meta.times) times = meta.times;
  if (!date || !times) return { unparsed: true, date: date || null };
  const startDate = date;
  let endDate = meta.endDate || date;
  const startMinutes = times.start.hours * 60 + times.start.minutes;
  const endMinutes = times.end.hours * 60 + times.end.minutes;
  if (isoOf(endDate) <= isoOf(startDate) && endMinutes <= startMinutes) {
    endDate = addDays(endDate, 1);
  }
  return {
    title,
    allDay: false,
    start: isoOf(startDate) + "T" + pad2(times.start.hours) + ":" + pad2(times.start.minutes),
    end: isoOf(endDate) + "T" + pad2(times.end.hours) + ":" + pad2(times.end.minutes),
    calendar,
    location: meta.place,
  };
}

function eventFromRow(row) {
  const button = row.querySelector('[role="button"][data-eventid]');
  if (!button) return null;
  const eventId = button.getAttribute("data-eventid") || "";
  if (!eventId) return null;
  const title = kit.text(button);
  const label = button.getAttribute("aria-label") || "";
  let timeCellText = "";
  const buttonCell = button.closest('[role="gridcell"]');
  if (buttonCell && buttonCell.previousElementSibling && buttonCell.previousElementSibling.getAttribute("role") === "gridcell") {
    timeCellText = kit.text(buttonCell.previousElementSibling);
  }
  if (!timeCellText) {
    for (const cell of Array.from(row.querySelectorAll('[role="gridcell"]'))) {
      if (cell === buttonCell) continue;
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
  }
  let dateCellText = "";
  const headingButton = row.querySelector('h2 button[aria-label]');
  if (headingButton) dateCellText = headingButton.getAttribute("aria-label") || "";
  if (!dateCellText) {
    for (const cell of Array.from(row.querySelectorAll('[role="gridcell"]'))) {
      if (cell === buttonCell) continue;
      const direct = Array.from(cell.childNodes)
        .filter((node) => node.nodeType === 3)
        .map((node) => node.textContent)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (direct && /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}/.test(direct)) {
        dateCellText = direct;
        break;
      }
    }
  }
  const calendarCell = row.querySelector("[data-text]");
  const calendarCellText = calendarCell ? calendarCell.getAttribute("data-text") || "" : "";
  const parsed = parseEventFields({ title, label, timeCellText, calendarCellText, dateCellText });
  if (!parsed) return null;
  if (parsed.unparsed) return { unparsed: true, date: parsed.date || null, eventId, title };
  return {
    eventId,
    title: parsed.title,
    start: parsed.start,
    end: parsed.end,
    allDay: parsed.allDay,
    calendar: parsed.calendar,
    location: parsed.location,
  };
}

function lastDateOf(event) {
  if (event.allDay) return addDays(parseIsoDate(event.end, "end"), -1);
  return parseIsoDate(event.end.slice(0, 10), "end");
}
// --- pure helpers end ---

function mainHeadingLabel() {
  const heading = document.querySelector('[role="main"] h1');
  return heading ? (heading.getAttribute("aria-label") || heading.innerText || "") : "";
}

function isForbiddenPage() {
  return /403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "");
}

function eventRows() {
  return Array.from(document.querySelectorAll('[role="main"] [role="grid"] [role="row"]')).filter((row) =>
    row.querySelector('[role="button"][data-eventid]')
  );
}

function searchHeadingCount(label) {
  const text = String(label || "").trim();
  if (!/^Search results\./i.test(text)) return null;
  if (/No events found/i.test(text)) return 0;
  const match = text.match(/([\d,]+)\s+events?\s+found/i);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

function searchResourceCount() {
  try {
    return performance
      .getEntriesByType("resource")
      .filter((entry) => /\/calendar\/u\/0\/(?:search|sync\.(?:fetch|prefetch)eventrange)/i.test(entry.name || "")).length;
  } catch (error) {
    return -1;
  }
}

function searchSignature() {
  const rows = eventRows();
  const keys = rows.map((row) => {
    const button = row.querySelector('[role="button"][data-eventid]');
    if (!button) return "";
    return (button.getAttribute("data-eventid") || "") + "|" + (button.getAttribute("aria-label") || "");
  });
  const main = document.querySelector('[role="main"]');
  const mainText = main ? main.innerText || "" : "";
  return mainHeadingLabel() + "|" + keys.join(";") + "|" + (/No results found/i.test(mainText) ? "empty" : "");
}

async function waitForSearchLoaded() {
  const deadline = Date.now() + 30000;
  let lastResourceCount = searchResourceCount();
  let lastResourceChange = Date.now();
  let lastSignature = null;
  let signatureSince = Date.now();
  let countMatchSince = 0;
  let lastCountMatched = false;
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    const heading = mainHeadingLabel();
    const headingCount = searchHeadingCount(heading);
    if (headingCount !== null) {
      const rows = eventRows().length;
      const resources = searchResourceCount();
      const now = Date.now();
      if (resources !== lastResourceCount) {
        lastResourceCount = resources;
        lastResourceChange = now;
      }
      const countOk = rows === headingCount;
      if (countOk) {
        if (!lastCountMatched) {
          lastCountMatched = true;
          countMatchSince = now;
        }
      } else {
        lastCountMatched = false;
        countMatchSince = 0;
      }
      const signature = searchSignature();
      if (signature !== lastSignature) {
        lastSignature = signature;
        signatureSince = now;
      }
      const resourceQuiet = resources < 0 ? now - signatureSince >= 2500 : now - lastResourceChange >= 1200;
      if (countOk && resourceQuiet && now - signatureSince >= 350 && now - countMatchSince >= 350) {
        return { headingCount, rows, resources };
      }
    }
    await kit.sleep(100);
  }
  throw new Error("Google Calendar's search results didn't finish loading.");
}

async function confirmSearchStable() {
  const deadline = Date.now() + 15000;
  let lastResourceCount = searchResourceCount();
  let lastResourceChange = Date.now();
  let candidate = searchSignature();
  let candidateSince = Date.now();
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    await kit.sleep(100);
    const heading = mainHeadingLabel();
    const headingCount = searchHeadingCount(heading);
    if (headingCount === null) continue;
    const resources = searchResourceCount();
    const now = Date.now();
    if (resources !== lastResourceCount) {
      lastResourceCount = resources;
      lastResourceChange = now;
    }
    const rows = eventRows().length;
    const signature = searchSignature();
    if (signature !== candidate) {
      candidate = signature;
      candidateSince = now;
    }
    const countOk = rows === headingCount;
    const resourceQuiet = resources < 0 ? now - candidateSince >= 2000 : now - lastResourceChange >= 1200;
    if (countOk && resourceQuiet && now - candidateSince >= 1000) return candidate;
  }
  throw new Error("Google Calendar's search results kept changing and didn't settle.");
}

await waitForSearchLoaded();
await confirmSearchStable();
let heading = mainHeadingLabel();
const loadedCount = searchHeadingCount(heading);
if (loadedCount === 0) {
  return { count: 0, events: [], note: "no events matched this search" };
}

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
  events.push({
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    calendar: event.calendar,
    location: event.location,
  });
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
