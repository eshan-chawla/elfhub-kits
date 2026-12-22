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
  const match = (todayButton.getAttribute("aria-label") || "").match(/^Today, ([A-Za-z]+), ([A-Za-z]+) (\d{1,2})(?:, (\d{4}))?$/);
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

function gridSignature() {
  const rows = Array.from(document.querySelectorAll('[role="main"] [role="grid"] [role="row"]'));
  const ids = [];
  for (const row of rows) {
    const button = row.querySelector('[role="button"][data-eventid]');
    if (button) ids.push(button.getAttribute("data-eventid") || "");
  }
  return mainHeadingLabel() + "|" + ids.length + "|" + ids.slice(0, 3).join(",") + "|" + (ids[ids.length - 1] || "");
}

async function waitForAgendaDate(date) {
  const wanted = humanDate(date);
  const deadline = Date.now() + 20000;
  let lastSignature = null;
  let stableSince = 0;
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    const label = mainHeadingLabel();
    if (label.includes("Schedule starting") && label.includes(wanted)) {
      const grid = document.querySelector('[role="main"] [role="grid"]');
      const main = document.querySelector('[role="main"]');
      if (grid || /no events/i.test(main ? main.innerText : "")) {
        const signature = gridSignature();
        const now = Date.now();
        if (signature !== lastSignature) {
          lastSignature = signature;
          stableSince = now;
        } else if (now - stableSince >= 600) {
          return;
        }
      }
    }
    await kit.sleep(150);
  }
  throw new Error("Google Calendar didn't open the agenda for " + wanted + ": is the page signed in?");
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

async function readAgendaRange(from, to) {
  const fromKey = isoOf(from);
  const toKey = isoOf(to);
  const seen = new Set();
  const events = [];
  const unparsedEvents = [];
  let currentStart = from;
  let coveredThrough = null;
  let complete = false;
  let chunks = 0;
  let lastLoadedDate = null;
  while (true) {
    if (chunks >= 40) break;
    if (kit.timeLeft() < 8000) break;
    await openAgendaDate(currentStart);
    chunks += 1;
    const rows = kit.findAll('[role="main"] [role="grid"] [role="row"]');
    let chunkLastDate = null;
    let newCount = 0;
    for (const row of rows) {
      const event = eventFromRow(row);
      if (!event) continue;
      if (event.unparsed) {
        const dateKey = event.date ? isoOf(event.date) : null;
        if (dateKey && (dateKey < fromKey || dateKey > toKey)) continue;
        const key = "unparsed|" + (event.eventId || "") + "|" + (dateKey || "") + "|" + (event.title || "");
        if (!seen.has(key)) {
          seen.add(key);
          unparsedEvents.push(event);
          newCount += 1;
        }
        continue;
      }
      const startKey = event.start.slice(0, 10);
      if (!chunkLastDate || startKey > chunkLastDate) chunkLastDate = startKey;
      const key = event.eventId + "|" + event.start;
      if (!seen.has(key)) {
        seen.add(key);
        events.push(event);
        newCount += 1;
      }
    }
    if (!chunkLastDate) {
      complete = true;
      coveredThrough = toKey;
      break;
    }
    lastLoadedDate = chunkLastDate;
    if (chunkLastDate > toKey) {
      complete = true;
      coveredThrough = toKey;
      break;
    }
    if (newCount === 0) {
      complete = true;
      coveredThrough = toKey;
      break;
    }
    currentStart = parseIsoDate(chunkLastDate, "date");
  }
  if (!complete) coveredThrough = lastLoadedDate || fromKey;
  const inRange = events.filter(
    (event) => event.start.slice(0, 10) <= toKey && isoOf(lastDateOf(event)) >= fromKey
  );
  return { events: inRange, unparsedEvents, complete, coveredThrough, chunks };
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
  notes.push("events after " + loaded.coveredThrough + " weren't loaded; slots are only checked through " + loaded.coveredThrough);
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
