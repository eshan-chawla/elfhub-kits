// Lists the calendars in the side list and whether each is shown.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

try {
  await kit.waitFor('[role="main"]', 20000);
} catch (waitingError) {
  throw new Error("Google Calendar didn't load: are you signed in to Calendar in this window?");
}

const listSelector = '[aria-label="My calendars"], [aria-label="Other calendars"]';
if (!kit.find(listSelector)) {
  const drawerButton = Array.from(document.querySelectorAll('[aria-label="Main drawer"], [aria-label="Main menu"]')).find(visible);
  if (drawerButton) {
    drawerButton.click();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && !kit.find(listSelector)) await kit.sleep(150);
  }
}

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

const result = { count: calendars.length, calendars };
if (!calendars.length) {
  result.note = "The calendar list wasn't readable: open the side drawer or check that Google Calendar is in English.";
}
return result;
