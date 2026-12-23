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
  const match = source.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:[-–—]|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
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

function parseTimeOfDay(text) {
  const match = String(text || "").replace(/\s+/g, " ").trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = match[2] !== undefined ? Number(match[2]) : 0;
  if (minute > 59) return null;
  if (match[3]) {
    if (hour < 1 || hour > 12) return null;
    const value = timeFromParts(hour, minute, match[3].toLowerCase());
    return value.hours <= 23 ? value : null;
  }
  if (hour > 23) return null;
  return { hours: hour, minutes: minute };
}

function parseTimeCellText(text) {
  const trimmed = String(text || "").replace(/\s+/g, " ").trim();
  if (/^all day$/i.test(trimmed)) return { allDay: true, times: null };
  if (!trimmed) return null;
  const times = parseTimeRange(trimmed);
  if (!times) return null;
  return { allDay: false, times };
}

function parseAriaTimedRange(label) {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  const match = text.match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})\s+at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+to\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})\s+at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i
  );
  if (!match) return null;
  const startClock = parseTimeOfDay(match[4]);
  const endClock = parseTimeOfDay(match[8]);
  if (!startClock || !endClock) return null;
  return {
    startDate: { year: Number(match[3]), month: MONTHS.indexOf(match[1]) + 1, day: Number(match[2]) },
    endDate: { year: Number(match[7]), month: MONTHS.indexOf(match[5]) + 1, day: Number(match[6]) },
    start: startClock,
    end: endClock,
  };
}

function parseDayMarker(label) {
  const text = String(label || "");
  const matches = Array.from(text.matchAll(/ \(Day (\d+) of (\d+)\)(?=,|$)/g));
  if (!matches.length) return null;
  const match = matches[matches.length - 1];
  const markerStart = match.index;
  const before = text.slice(0, markerStart);
  const lastComma = before.lastIndexOf(", ");
  const title = lastComma >= 0 ? before.slice(lastComma + 2).trim() : before.trim();
  return { day: Number(match[1]), days: Number(match[2]), title };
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
  const source = String(text || "");
  const match = source.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,?\s*(\d{4}))?/
  );
  if (match) {
    const year = match[3] ? Number(match[3]) : new Date().getFullYear();
    return { year, month: MONTHS.indexOf(match[1]) + 1, day: Number(match[2]) };
  }
  const dayFirst = source.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (dayFirst) {
    const key = dayFirst[2].slice(0, 3).toLowerCase();
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    if (months[key]) return { year: Number(dayFirst[3]), month: months[key], day: Number(dayFirst[1]) };
  }
  return null;
}

function parseEventFields(input) {
  const displayTitle = String(input.title || "").trim();
  const label = String(input.label || "");
  const split = splitLabelAfterTitle(label, displayTitle);
  const meta = parseMetaFromRemainder(split.text);
  const timeCell = parseTimeCellText(input.timeCellText);
  const allDay = timeCell ? timeCell.allDay : split.allDayPrefix;
  const calendar = String(input.calendarCellText || "").trim() || calendarFromRemainder(split.text);
  const cellDate = parseDateFromCell(input.dateCellText);
  const dayMarker = parseDayMarker(label);
  let title = displayTitle;
  if (dayMarker) {
    const displayMarker = " (Day " + dayMarker.day + "/" + dayMarker.days + ")";
    if (title.endsWith(displayMarker)) title = title.slice(0, -displayMarker.length);
    else if (dayMarker.title) title = dayMarker.title;
  }
  const place = String(input.placeCellText || "").trim() || meta.place;
  if (allDay) {
    const date = meta.date || cellDate;
    if (!date) return { unparsed: true, date: null };
    const start = isoOf(date);
    const lastDay = meta.endDate && isoOf(meta.endDate) > start ? meta.endDate : date;
    return { title, allDay: true, start, end: isoOf(addDays(lastDay, 1)), calendar, location: place };
  }
  let times = null;
  if (timeCell && !timeCell.allDay) times = timeCell.times;
  if (!times && split.titleRemoved && meta.times) times = meta.times;
  if (!times) {
    const firstComma = label.indexOf(", ");
    if (firstComma > 0) times = parseTimeRange(label.slice(0, firstComma));
  }
  const ariaRange = parseAriaTimedRange(label);
  if (ariaRange) {
    return {
      title,
      allDay: false,
      start: isoOf(ariaRange.startDate) + "T" + pad2(ariaRange.start.hours) + ":" + pad2(ariaRange.start.minutes),
      end: isoOf(ariaRange.endDate) + "T" + pad2(ariaRange.end.hours) + ":" + pad2(ariaRange.end.minutes),
      calendar,
      location: place,
    };
  }
  const baseDate = cellDate || meta.date;
  if (!baseDate || !times) return { unparsed: true, date: baseDate || null };
  let startDate = baseDate;
  let endDate = meta.endDate || baseDate;
  if (dayMarker) {
    startDate = addDays(baseDate, -(dayMarker.day - 1));
    endDate = addDays(baseDate, dayMarker.days - dayMarker.day);
  }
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
    location: place,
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
  let placeCellText = "";
  if (buttonCell) {
    for (const child of Array.from(buttonCell.children)) {
      if (child === button) continue;
      const text = kit.text(child);
      if (text) {
        placeCellText = text;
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
      if (direct && parseDateFromCell(direct)) {
        dateCellText = direct;
        break;
      }
    }
  }
  const calendarCell = row.querySelector("[data-text]");
  const calendarCellText = calendarCell ? calendarCell.getAttribute("data-text") || "" : "";
  const parsed = parseEventFields({ title, label, timeCellText, calendarCellText, dateCellText, placeCellText });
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
function parseClock(text, label) {
  const match = String(text || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error(label + " must be a time like 09:00");
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) throw new Error(label + " isn't a real time: " + text);
  return hours * 60 + minutes;
}

function minutesToClock(total) {
  return pad2(Math.floor(total / 60)) + ":" + pad2(total % 60);
}

function utcMinutes(iso) {
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] || 0), Number(match[5] || 0)) / 60000;
}

function buildFreeSlots(events, options) {
  const DAY_MINUTES = 1440;
  const from = options.from;
  const to = options.to;
  const fromKey = isoOf(from);
  const toKey = isoOf(to);
  const workStart = options.workStart;
  const workEnd = options.workEnd;
  const minMinutes = options.minMinutes;
  const weekdaysOnly = options.weekdaysOnly;
  const allDayIsBusy = options.allDayIsBusy === true;
  const nowMinutes = options.nowMinutes === undefined ? null : options.nowMinutes;
  const todayKey = options.todayKey || null;
  const busyByDate = {};
  const allDayDates = new Set();
  const uncertainDates = new Set();
  let unreadableCount = 0;

  for (const event of events) {
    if (event.unparsed) {
      unreadableCount += 1;
      if (event.date) {
        const key = isoOf(event.date);
        if (key >= fromKey && key <= toKey) uncertainDates.add(key);
      } else {
        for (let date = from; isoOf(date) <= toKey; date = addDays(date, 1)) uncertainDates.add(isoOf(date));
      }
      continue;
    }
    if (event.allDay) {
      const startDate = parseIsoDate(event.start, "start");
      const endDate = parseIsoDate(event.end, "end");
      for (let date = startDate; isoOf(date) < isoOf(endDate); date = addDays(date, 1)) {
        const key = isoOf(date);
        if (key < fromKey || key > toKey) continue;
        allDayDates.add(key);
        if (allDayIsBusy) {
          if (!busyByDate[key]) busyByDate[key] = [];
          busyByDate[key].push([0, DAY_MINUTES]);
        }
      }
      continue;
    }
    const startMinutes = utcMinutes(event.start);
    const endMinutes = utcMinutes(event.end);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
      unreadableCount += 1;
      const dateKey = typeof event.start === "string" ? event.start.slice(0, 10) : null;
      if (dateKey && dateKey >= fromKey && dateKey <= toKey) uncertainDates.add(dateKey);
      else if (!dateKey) {
        for (let date = from; isoOf(date) <= toKey; date = addDays(date, 1)) uncertainDates.add(isoOf(date));
      }
      continue;
    }
    for (let date = from; isoOf(date) <= toKey; date = addDays(date, 1)) {
      const dayStart = Date.UTC(date.year, date.month - 1, date.day) / 60000;
      const dayEnd = dayStart + DAY_MINUTES;
      const clipStart = Math.max(startMinutes, dayStart);
      const clipEnd = Math.min(endMinutes, dayEnd);
      if (clipEnd <= clipStart) continue;
      const key = isoOf(date);
      if (!busyByDate[key]) busyByDate[key] = [];
      busyByDate[key].push([clipStart - dayStart, clipEnd - dayStart]);
    }
  }

  const slots = [];
  for (let date = from; isoOf(date) <= toKey; date = addDays(date, 1)) {
    const key = isoOf(date);
    const dayOfWeek = weekdayOf(date);
    if (weekdaysOnly && (dayOfWeek === 0 || dayOfWeek === 6)) continue;
    if (uncertainDates.has(key)) continue;
    let dayStart = workStart;
    if (todayKey && key === todayKey && nowMinutes !== null) {
      dayStart = Math.max(workStart, Math.ceil(nowMinutes));
    }
    if (dayStart >= workEnd) continue;
    const busy = (busyByDate[key] || []).slice().sort((first, second) => first[0] - second[0]);
    const merged = [];
    for (const interval of busy) {
      const start = Math.max(workStart, Math.min(workEnd, interval[0]));
      const end = Math.max(workStart, Math.min(workEnd, interval[1]));
      if (end <= start) continue;
      if (!merged.length || start > merged[merged.length - 1][1]) merged.push([start, end]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], end);
    }
    let cursor = dayStart;
    for (const interval of merged) {
      if (interval[1] <= cursor) continue;
      if (interval[0] - cursor >= minMinutes) {
        slots.push({
          date: key,
          start: key + "T" + minutesToClock(cursor),
          end: key + "T" + minutesToClock(interval[0]),
          minutes: interval[0] - cursor,
        });
      }
      cursor = Math.max(cursor, interval[1]);
      if (cursor >= workEnd) break;
    }
    if (workEnd - cursor >= minMinutes) {
      slots.push({
        date: key,
        start: key + "T" + minutesToClock(cursor),
        end: key + "T" + minutesToClock(workEnd),
        minutes: workEnd - cursor,
      });
    }
  }
  return {
    slots,
    allDayDates: Array.from(allDayDates).sort(),
    uncertainDates: Array.from(uncertainDates).sort(),
    unreadableCount,
  };
}
// --- pure helpers end ---

function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function todayOnPage() {
  const todayButton = Array.from(document.querySelectorAll("button[aria-label]")).find((button) =>
    /^Today, /.test(button.getAttribute("aria-label") || "")
  );
  if (!todayButton) return null;
  const label = todayButton.getAttribute("aria-label") || "";
  const match = label.match(/^Today, ([A-Za-z]+), ([A-Za-z]+) (\d{1,2})(?:, (\d{4}))?$/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2]) + 1;
  if (!month) return null;
  let year = match[4] ? Number(match[4]) : null;
  if (!year) {
    const table = document.querySelector("table[aria-label]");
    const header = table ? (table.getAttribute("aria-label") || "").match(/^([A-Za-z]+) (\d{4})$/) : null;
    if (header && MONTHS.includes(header[1])) {
      const headerYear = Number(header[2]);
      const headerMonth = MONTHS.indexOf(header[1]) + 1;
      year = headerYear;
      if (month - headerMonth > 6) year -= 1;
      else if (month - headerMonth < -6) year += 1;
    } else {
      year = new Date().getFullYear();
    }
  }
  return { year, month, day: Number(match[3]) };
}

function mainHeadingLabel() {
  const heading = document.querySelector('[role="main"] h1');
  return heading ? (heading.getAttribute("aria-label") || heading.innerText || "") : "";
}

function isForbiddenPage() {
  return /403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "");
}

async function waitForCalendarPage() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    if (document.querySelector('[role="main"] h1')) return;
    await kit.sleep(150);
  }
  throw new Error("Google Calendar didn't load: are you signed in to Calendar in this window?");
}

function eventRows() {
  return Array.from(document.querySelectorAll('[role="main"] [role="grid"] [role="row"]')).filter((row) =>
    row.querySelector('[role="button"][data-eventid]')
  );
}

function parseHeadingEventCount(label) {
  const text = String(label || "").trim();
  if (!/^Schedule starting\b/i.test(text)) return null;
  const match = text.match(/,\s*([\d,]+)\s+events?\b/i);
  if (match) return Number(match[1].replace(/,/g, ""));
  if (!/\bevents?\b/i.test(text)) return 0;
  return null;
}

function eventRangeResourceCount() {
  try {
    return performance.getEntriesByType("resource").filter((entry) => /fetcheventrange/i.test(entry.name || "")).length;
  } catch (error) {
    return -1;
  }
}

function lookForMoreButton() {
  return (
    Array.from(document.querySelectorAll('button, [role="button"]')).find((button) => {
      if (!visible(button)) return false;
      const label = (button.getAttribute("aria-label") || button.innerText || "").replace(/\s+/g, " ").trim();
      return /^look for more$/i.test(label);
    }) || null
  );
}

function showingUntilDate() {
  const main = document.querySelector('[role="main"]');
  const text = main ? main.innerText || "" : "";
  const match = text.match(/Showing events until ([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})/);
  if (!match) return null;
  const key = match[1].slice(0, 3).toLowerCase();
  const monthNames = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const month = monthNames[key];
  if (!month) return null;
  return { year: Number(match[3]), month, day: Number(match[2]) };
}

function agendaSignature() {
  const rows = eventRows();
  const keys = rows.map((row) => {
    const button = row.querySelector('[role="button"][data-eventid]');
    if (!button) return "";
    return (button.getAttribute("data-eventid") || "") + "|" + (button.getAttribute("aria-label") || "");
  });
  const footer = showingUntilDate();
  const footerText = footer ? isoOf(footer) : "";
  return mainHeadingLabel() + "|" + keys.join(";") + "|" + footerText + "|" + (lookForMoreButton() ? "more" : "");
}

async function waitForAgendaLoaded(date) {
  const wanted = humanDate(date);
  const deadline = Date.now() + 30000;
  let lastResourceCount = eventRangeResourceCount();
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
    if (heading.includes("Schedule starting") && heading.includes(wanted)) {
      const headingCount = parseHeadingEventCount(heading);
      const rows = eventRows().length;
      const resources = eventRangeResourceCount();
      const now = Date.now();
      if (resources !== lastResourceCount) {
        lastResourceCount = resources;
        lastResourceChange = now;
      }
      const countOk = headingCount !== null && rows === headingCount;
      if (countOk) {
        if (!lastCountMatched) {
          lastCountMatched = true;
          countMatchSince = now;
        }
      } else {
        lastCountMatched = false;
        countMatchSince = 0;
      }
      const signature = agendaSignature();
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
  throw new Error("Google Calendar's agenda didn't finish loading for " + wanted + ".");
}

async function confirmAgendaStable(date) {
  const wanted = humanDate(date);
  const deadline = Date.now() + 15000;
  let lastResourceCount = eventRangeResourceCount();
  let lastResourceChange = Date.now();
  let candidate = agendaSignature();
  let candidateSince = Date.now();
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    await kit.sleep(100);
    const heading = mainHeadingLabel();
    if (!(heading.includes("Schedule starting") && heading.includes(wanted))) continue;
    const resources = eventRangeResourceCount();
    const now = Date.now();
    if (resources !== lastResourceCount) {
      lastResourceCount = resources;
      lastResourceChange = now;
    }
    const headingCount = parseHeadingEventCount(heading);
    const rows = eventRows().length;
    const signature = agendaSignature();
    if (signature !== candidate) {
      candidate = signature;
      candidateSince = now;
    }
    const countOk = headingCount !== null && rows === headingCount;
    const resourceQuiet = resources < 0 ? now - candidateSince >= 2000 : now - lastResourceChange >= 1200;
    if (countOk && resourceQuiet && now - candidateSince >= 1000) return candidate;
  }
  throw new Error("Google Calendar's agenda for " + wanted + " kept changing and didn't settle.");
}

async function waitForAgendaDate(date) {
  await waitForAgendaLoaded(date);
}

async function openAgendaDate(date) {
  const today = todayOnPage();
  const isToday = today && today.year === date.year && today.month === date.month && today.day === date.day;
  if (isToday) {
    const label = mainHeadingLabel();
    if (!(label.includes("Schedule starting") && label.includes(humanDate(date)))) {
      const todayButton = Array.from(document.querySelectorAll("button[aria-label]")).find((button) =>
        /^Today, /.test(button.getAttribute("aria-label") || "")
      );
      if (!todayButton) throw new Error("Couldn't find Google Calendar's Today button.");
      todayButton.click();
    }
    await waitForAgendaDate(date);
    return;
  }
  for (let step = 0; step < 72; step += 1) {
    const table = document.querySelector("table[aria-label]");
    const header = table ? (table.getAttribute("aria-label") || "").match(/^([A-Za-z]+) (\d{4})$/) : null;
    if (!header || !MONTHS.includes(header[1])) {
      throw new Error("Couldn't read the month shown in Google Calendar's mini calendar.");
    }
    const shownYear = Number(header[2]);
    const shownMonth = MONTHS.indexOf(header[1]) + 1;
    const difference = (date.year - shownYear) * 12 + (date.month - shownMonth);
    if (difference === 0) break;
    const buttonLabel = difference > 0 ? "Next month" : "Previous month";
    const arrow = Array.from(document.querySelectorAll("button[aria-label]")).find(
      (button) => (button.getAttribute("aria-label") || "") === buttonLabel
    );
    if (!arrow) throw new Error("Couldn't find the mini calendar's " + buttonLabel + " button.");
    const before = header[1] + " " + header[2];
    arrow.click();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const current = document.querySelector("table[aria-label]");
      const currentLabel = current ? current.getAttribute("aria-label") || "" : "";
      if (currentLabel !== before) break;
      await kit.sleep(100);
    }
    if (step === 71) throw new Error("Couldn't reach " + MONTHS[date.month - 1] + " " + date.year + " in the mini calendar.");
  }
  const weekday = weekdayName(date);
  const monthName = MONTHS[date.month - 1];
  const dayButtons = Array.from(document.querySelectorAll("button[aria-label]")).filter((button) => {
    const label = button.getAttribute("aria-label") || "";
    return label.startsWith(date.day + ", ") || label.startsWith(monthName + " " + date.day + ",");
  });
  const target =
    dayButtons.find((button) => (button.getAttribute("aria-label") || "") === date.day + ", " + weekday) ||
    dayButtons.find((button) => (button.getAttribute("aria-label") || "") === monthName + " " + date.day + ", " + weekday) ||
    dayButtons.find((button) => (button.getAttribute("aria-label") || "").includes(weekday));
  if (!target) throw new Error("Couldn't find " + humanDate(date) + " in the mini calendar.");
  target.click();
  await waitForAgendaDate(date);
}

function readAgendaRows() {
  const events = [];
  const unparsedEvents = [];
  let chunkLastDate = null;
  let eventRowCount = 0;
  for (const row of eventRows()) {
    eventRowCount += 1;
    const event = eventFromRow(row);
    if (!event) continue;
    if (event.unparsed) {
      unparsedEvents.push(event);
      if (event.date) {
        const key = isoOf(event.date);
        if (!chunkLastDate || key > chunkLastDate) chunkLastDate = key;
      }
      continue;
    }
    events.push(event);
    const startKey = event.start.slice(0, 10);
    if (!chunkLastDate || startKey > chunkLastDate) chunkLastDate = startKey;
  }
  return { events, unparsedEvents, chunkLastDate, eventRowCount };
}

async function readAgendaRange(from, to) {
  const fromKey = isoOf(from);
  const toKey = isoOf(to);
  const seen = new Set();
  const events = [];
  const unparsedEvents = [];
  let currentStart = from;
  let coveredThrough = null;
  let complete = false;
  let reason = "";
  let chunks = 0;
  let lookMoreClicks = 0;
  let lastProvenDate = null;
  const mergeRows = (rows) => {
    let added = 0;
    for (const event of rows.events) {
      const key = event.eventId + "|" + event.start;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push(event);
      added += 1;
    }
    for (const event of rows.unparsedEvents) {
      const dateKey = event.date ? isoOf(event.date) : null;
      const key = "unparsed|" + (event.eventId || "") + "|" + (dateKey || "") + "|" + (event.title || "");
      if (seen.has(key)) continue;
      seen.add(key);
      unparsedEvents.push(event);
      added += 1;
    }
    return added;
  };

  while (!complete) {
    if (chunks >= 40) {
      reason = "stopped after 40 agenda pages";
      break;
    }
    if (kit.timeLeft() < 10000) {
      reason = "ran short of time";
      break;
    }
    await openAgendaDate(currentStart);
    chunks += 1;
    let nextStart = null;
    let movedOn = false;

    while (true) {
      let rows = readAgendaRows();
      let footerDate = showingUntilDate();
      let lookMore = lookForMoreButton();
      let confirmed = false;
      if (rows.eventRowCount < 40) {
        await confirmAgendaStable(currentStart);
        confirmed = true;
        rows = readAgendaRows();
        footerDate = showingUntilDate();
        lookMore = lookForMoreButton();
      }
      mergeRows(rows);
      let sawAfterTo =
        rows.events.some((event) => event.start.slice(0, 10) > toKey) ||
        rows.unparsedEvents.some((event) => event.date && isoOf(event.date) > toKey);

      if (sawAfterTo) {
        complete = true;
        coveredThrough = toKey;
        break;
      }

      if (footerDate && isoOf(footerDate) >= toKey) {
        if (!confirmed) {
          await confirmAgendaStable(currentStart);
          rows = readAgendaRows();
          footerDate = showingUntilDate();
          lookMore = lookForMoreButton();
          mergeRows(rows);
          sawAfterTo =
            rows.events.some((event) => event.start.slice(0, 10) > toKey) ||
            rows.unparsedEvents.some((event) => event.date && isoOf(event.date) > toKey);
          if (sawAfterTo) {
            complete = true;
            coveredThrough = toKey;
            break;
          }
        }
        if (footerDate && isoOf(footerDate) >= toKey) {
          complete = true;
          coveredThrough = toKey;
          break;
        }
      }

      if (footerDate && isoOf(footerDate) < toKey) {
        lastProvenDate = isoOf(footerDate);
        if (lookMore) {
          if (lookMoreClicks >= 20) {
            reason = "stopped after 20 Look for more clicks";
            coveredThrough = isoOf(footerDate);
            break;
          }
          const beforeSignature = agendaSignature();
          lookMore.click();
          lookMoreClicks += 1;
          await kit.sleep(100);
          await waitForAgendaLoaded(currentStart);
          const afterSignature = agendaSignature();
          if (afterSignature === beforeSignature) {
            reason = "Look for more didn't advance the agenda";
            coveredThrough = isoOf(footerDate);
            break;
          }
          continue;
        }
        nextStart = addDays(footerDate, 1);
        movedOn = true;
        break;
      }

      if (rows.chunkLastDate) {
        lastProvenDate = rows.chunkLastDate;
        if (rows.chunkLastDate === isoOf(currentStart)) {
          reason = "couldn't advance past " + rows.chunkLastDate + " (more events on that day than one agenda page)";
          coveredThrough = isoOf(addDays(currentStart, -1));
          break;
        }
        nextStart = parseIsoDate(rows.chunkLastDate, "next start");
        movedOn = true;
        break;
      }

      if (rows.eventRowCount === 0) {
        reason = "the agenda showed no events and no end-of-schedule marker";
        coveredThrough = lastProvenDate || isoOf(addDays(from, -1));
        break;
      }

      reason = "couldn't find a date to move on to";
      coveredThrough = lastProvenDate || isoOf(addDays(from, -1));
      break;
    }

    if (complete) break;
    if (reason) break;
    if (!movedOn || !nextStart) {
      reason = "couldn't move on to the next agenda date";
      break;
    }
    currentStart = nextStart;
  }

  if (!complete) {
    coveredThrough = coveredThrough || lastProvenDate || isoOf(addDays(from, -1));
  }
  const inRange = events.filter(
    (event) => event.start.slice(0, 10) <= toKey && isoOf(lastDateOf(event)) >= fromKey
  );
  return { events: inRange, unparsedEvents, complete, coveredThrough, chunks, reason };
}

function calendarNowFromPage() {
  const offsetElement = document.getElementById("xGmtOffset");
  if (!offsetElement) return null;
  const offsetMs = Number((offsetElement.textContent || "").trim());
  if (!Number.isFinite(offsetMs) || Math.abs(offsetMs) > 18 * 60 * 60 * 1000) return null;
  const now = new Date(Date.now() + offsetMs);
  const timezoneElement = document.getElementById("xTimezone");
  return {
    date: { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() },
    minutes: now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60,
    timezone: timezoneElement ? (timezoneElement.textContent || "").trim() : "",
  };
}

const inputs = kit.inputs;
const explicitStart = inputs["start-date"] ? parseIsoDate(inputs["start-date"], "start-date") : null;
const explicitEnd = inputs["end-date"] ? parseIsoDate(inputs["end-date"], "end-date") : null;
if (explicitStart && explicitEnd && isoOf(explicitEnd) < isoOf(explicitStart)) {
  throw new Error("end-date is before start-date.");
}
const minMinutes = Math.max(1, Number(inputs["min-minutes"]) || 30);
const workStart = parseClock(inputs["work-start"] || "09:00", "work-start");
const workEnd = parseClock(inputs["work-end"] || "17:00", "work-end");
if (workEnd <= workStart) throw new Error("work-end must be later than work-start.");
const weekdaysOnly = inputs["weekdays-only"] !== false;
const allDayIsBusy = inputs["all-day-is-busy"] === true;

await waitForCalendarPage();
const pageNow = calendarNowFromPage();
const todayButtonDate = todayOnPage();
const today = pageNow ? pageNow.date : todayButtonDate;
if (!today && (!explicitStart || !explicitEnd)) {
  throw new Error("Couldn't tell today's date from Google Calendar's Today button or timezone.");
}
const from = explicitStart || today;
const to = explicitEnd || (explicitStart ? explicitStart : addDays(from, 7));

const loaded = await readAgendaRange(from, to);
const effectiveTo = loaded.complete ? to : parseIsoDate(loaded.coveredThrough, "completeThrough");
const todayKey = today ? isoOf(today) : null;
const nowMinutes = pageNow ? pageNow.minutes : null;
const eventsForSlots = loaded.events.concat(loaded.unparsedEvents);
const built = buildFreeSlots(eventsForSlots, {
  from,
  to: effectiveTo,
  workStart,
  workEnd,
  minMinutes,
  weekdaysOnly,
  allDayIsBusy,
  nowMinutes,
  todayKey,
});

const result = {
  from: isoOf(from),
  to: isoOf(to),
  completeThrough: loaded.coveredThrough,
  count: built.slots.length,
  slots: built.slots,
  allDayDates: built.allDayDates,
  uncertainDates: built.uncertainDates,
};
const notes = [];
if (!loaded.complete) {
  notes.push(
    "events after " + loaded.coveredThrough + " weren't loaded" +
      (loaded.reason ? " (" + loaded.reason + ")" : "") +
      "; slots are only checked through " + loaded.coveredThrough
  );
}
if (built.uncertainDates.length) {
  notes.push(
    "left out " + built.uncertainDates.join(", ") +
      " because an event's time couldn't be read"
  );
}
if (built.allDayDates.length) {
  if (allDayIsBusy) notes.push("all-day events on " + built.allDayDates.join(", ") + " were treated as busy");
  else notes.push("all-day events on " + built.allDayDates.join(", ") + " were not treated as busy (set all-day-is-busy=true to block those days)");
}
if (todayKey && todayKey >= isoOf(from) && todayKey <= isoOf(effectiveTo) && nowMinutes === null) {
  notes.push("couldn't read the current time in the calendar's timezone; today's slots may include times that have already passed");
}
if (!built.slots.length) notes.push("no free slots of at least " + minMinutes + " minutes in this range");
if (notes.length) result.note = notes.join("; ");
return result;
