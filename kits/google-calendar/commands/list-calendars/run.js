// Lists the calendars in the side list and whether each is shown.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function isForbiddenPage() {
  return /403/.test(document.title || "") || /Error 403/i.test(document.body ? document.body.innerText : "");
}

const listSelector = '[aria-label="My calendars"], [aria-label="Other calendars"]';

async function waitForPage() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (isForbiddenPage()) {
      throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
    }
    if (document.querySelector('[role="main"]')) return;
    await kit.sleep(150);
  }
  throw new Error("Google Calendar didn't load: are you signed in to Calendar in this window?");
}

function readCalendars() {
  const calendars = [];
  const seen = new Set();
  for (const list of kit.findAll(listSelector)) {
    const section = list.getAttribute("aria-label") || "";
    for (const row of Array.from(list.querySelectorAll('li[role="listitem"], div[role="presentation"]'))) {
      const checkbox = row.querySelector('input[type="checkbox"]');
      if (!checkbox) continue;
      const name = (checkbox.getAttribute("aria-label") || kit.text(row) || "").trim();
      if (!name) continue;
      const key = section + "|" + name;
      if (seen.has(key)) continue;
      seen.add(key);
      calendars.push({ name, shown: Boolean(checkbox.checked), section });
    }
  }
  return calendars;
}

await waitForPage();

if (!kit.find(listSelector)) {
  const drawerButton = Array.from(document.querySelectorAll('[aria-label="Main drawer"], [aria-label="Main menu"]')).find(visible);
  if (drawerButton) drawerButton.click();
}

let lastSignature = "";
let stableSince = 0;
let calendars = [];
const deadline = Date.now() + 12000;
while (Date.now() < deadline) {
  if (isForbiddenPage()) {
    throw new Error("Google Calendar returned Error 403 (Forbidden): Google briefly rate-limits rapid reloads. Wait a few seconds and run the command again.");
  }
  calendars = readCalendars();
  const signature = calendars.map((calendar) => calendar.section + "|" + calendar.name + "|" + calendar.shown).join(";");
  if (signature) {
    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= 600) {
      break;
    }
  }
  await kit.sleep(150);
}

if (!calendars.length) {
  throw new Error("The calendar list didn't appear in Google Calendar's side drawer: open the drawer or check that Google Calendar is in English.");
}
return { count: calendars.length, calendars };
