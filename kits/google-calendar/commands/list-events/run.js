// Lists events in Google Calendar for a day or an inclusive date range, from the Schedule (agenda) view.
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
  return WEEKDAYS[new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()];
}

function humanDate(date) {
  return weekdayOf(date) + ", " + MONTHS[date.month - 1] + " " + date.day + ", " + date.year;
}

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

  const weekday = weekdayOf(date);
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
  const link = new URL("/calendar/event?eid=" + encodeURIComponent(eventId), location.origin).href;
  return {
    eventId,
    title,
    start,
    end,
    allDay,
    calendar,
    location: eventPlace,
    link,
  };
}

function lastDateOf(event) {
  if (event.allDay) return addDays(parseIsoDate(event.end, "end"), -1);
  return parseIsoDate(event.end.slice(0, 10), "end");
}

const inputs = kit.inputs;
const explicitStart = inputs["start-date"] ? parseIsoDate(inputs["start-date"], "start-date") : null;
const explicitEnd = inputs["end-date"] ? parseIsoDate(inputs["end-date"], "end-date") : null;
if (explicitStart && explicitEnd && isoOf(explicitEnd) < isoOf(explicitStart)) {
  throw new Error("end-date is before start-date.");
}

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
  if (isoOf(parseIsoDate(event.start.slice(0, 10), "start")) > isoOf(to)) continue;
  if (isoOf(lastDateOf(event)) < isoOf(from)) continue;
  const key = event.eventId + "|" + event.start;
  if (seen.has(key)) continue;
  seen.add(key);
  events.push(event);
}

events.sort((first, second) => (first.start < second.start ? -1 : first.start > second.start ? 1 : 0));
const result = { from: isoOf(from), to: isoOf(to), count: events.length, events };
const notes = [];
if (unparsed) notes.push(unparsed + " event(s) couldn't be read because their time wasn't recognised");
if (events.length >= 200) notes.push("stopped at 200 events: narrow the date range");
if (notes.length) result.note = notes.join("; ");
// Google Calendar briefly rate-limits rapid reloads after navigating the agenda; leave a short pause.
await kit.sleep(3000);
return result;
