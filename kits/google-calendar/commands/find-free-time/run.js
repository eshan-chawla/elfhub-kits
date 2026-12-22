// Finds free slots inside working hours from the events shown in Google Calendar's Schedule view.
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_MINUTES = 1440;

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

async function waitForAgendaDate(date) {
  const wanted = humanDate(date);
  const deadline = Date.now() + 20000;
  let lastSignature = null;
  let stableSince = 0;
  while (Date.now() < deadline) {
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
  const dateMatch = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:\s*[–-]\s*(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{1,2}))?,?\s*(\d{4})?/
  );
  if (dateMatch) {
    const year = dateMatch[5] ? Number(dateMatch[5]) : new Date().getFullYear();
    const startMonth = MONTHS.indexOf(dateMatch[1]) + 1;
    const endMonth = dateMatch[3] ? MONTHS.indexOf(dateMatch[3]) + 1 : startMonth;
    result.date = { year, month: startMonth, day: Number(dateMatch[2]) };
    result.endDate = dateMatch[4] ? { year, month: endMonth, day: Number(dateMatch[4]) } : result.date;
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
  const date = meta.date;
  if (!date) return null;
  if (allDay) {
    const lastDay = meta.endDate && meta.endDate.month && isoOf(meta.endDate) > isoOf(date) ? meta.endDate : date;
    return { eventId, allDay: true, start: isoOf(date), end: isoOf(addDays(lastDay, 1)) };
  }
  const times = meta.times || parseTimeRange(timeCellText);
  if (!times) return { unparsed: true };
  const endDate = meta.endDate || date;
  return {
    eventId,
    allDay: false,
    start: isoOf(date) + "T" + pad2(times.start.hours) + ":" + pad2(times.start.minutes),
    end: isoOf(endDate) + "T" + pad2(times.end.hours) + ":" + pad2(times.end.minutes),
  };
}

function utcMinutes(iso) {
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] || 0), Number(match[5] || 0)) / 60000;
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

try {
  await kit.waitFor('[role="main"] h1', 20000);
} catch (waitingError) {
  if (/403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "")) {
    throw new Error("Google Calendar returned Error 403 (Forbidden): wait a moment and try again.");
  }
  throw new Error("Google Calendar didn't load: are you signed in to Calendar in this window?");
}
const today = todayOnPage();
if (!today && (!explicitStart || !explicitEnd)) {
  throw new Error("Couldn't tell today's date from Google Calendar's Today button.");
}
const from = explicitStart || today;
const to = explicitEnd || (explicitStart ? explicitStart : addDays(from, 7));

await openAgendaDate(from);

const busyByDate = {};
let unparsed = 0;
for (const row of kit.findAll('[role="main"] [role="grid"] [role="row"]')) {
  const event = eventFromRow(row);
  if (!event) continue;
  if (event.unparsed) {
    unparsed += 1;
    continue;
  }
  if (event.allDay) {
    const startDate = parseIsoDate(event.start, "start");
    const endDate = parseIsoDate(event.end, "end");
    for (let date = startDate; isoOf(date) < isoOf(endDate); date = addDays(date, 1)) {
      if (isoOf(date) < isoOf(from) || isoOf(date) > isoOf(to)) continue;
      const key = isoOf(date);
      if (!busyByDate[key]) busyByDate[key] = [];
      busyByDate[key].push([0, DAY_MINUTES]);
    }
  } else {
    const startMinutes = utcMinutes(event.start);
    const endMinutes = utcMinutes(event.end);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) continue;
    for (let date = from; isoOf(date) <= isoOf(to); date = addDays(date, 1)) {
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
}

const slots = [];
for (let date = from; isoOf(date) <= isoOf(to); date = addDays(date, 1)) {
  const dayOfWeek = weekdayOf(date);
  if (weekdaysOnly && (dayOfWeek === 0 || dayOfWeek === 6)) continue;
  const key = isoOf(date);
  const busy = (busyByDate[key] || []).slice().sort((first, second) => first[0] - second[0]);
  const merged = [];
  for (const interval of busy) {
    const start = Math.max(workStart, Math.min(workEnd, interval[0]));
    const end = Math.max(workStart, Math.min(workEnd, interval[1]));
    if (end <= start) continue;
    if (!merged.length || start > merged[merged.length - 1][1]) merged.push([start, end]);
    else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], end);
  }
  let cursor = workStart;
  for (const interval of merged) {
    if (interval[0] - cursor >= minMinutes) {
      slots.push({
        date: key,
        start: key + "T" + minutesToClock(cursor),
        end: key + "T" + minutesToClock(interval[0]),
        minutes: interval[0] - cursor,
      });
    }
    cursor = Math.max(cursor, interval[1]);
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

const result = { from: isoOf(from), to: isoOf(to), count: slots.length, slots };
const notes = [];
if (unparsed) notes.push(unparsed + " event(s) couldn't be read because their time wasn't recognised");
if (!slots.length) notes.push("no free slots of at least " + minMinutes + " minutes in this range");
if (notes.length) result.note = notes.join("; ");
// Google Calendar briefly rate-limits rapid reloads after navigating the agenda; leave a short pause.
await kit.sleep(3000);
return result;
