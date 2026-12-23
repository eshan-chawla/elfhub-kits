// Reads one place's details from Google Maps.
function clean(value) {
  return String(value || "")
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function numberFrom(text) {
  const digits = String(text || "").replace(/[^\d]/g, "");
  return digits ? parseInt(digits, 10) : null;
}

function pageText() {
  return kit.text(document.body);
}

function noResultsMessage() {
  const text = pageText();
  if (!/can't find|Make sure your search is spelled correctly/i.test(text)) return "";
  const lines = (document.body.innerText || "").split("\n").map(clean).filter(Boolean);
  const found = lines.find((line) => /can't find/i.test(line));
  const hint = lines.find((line) => /Make sure your search is spelled correctly/i.test(line));
  return [found, hint].filter(Boolean).join(" ");
}

async function waitForPlaceState() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && kit.timeLeft() > 1500) {
    const feed = kit.find('[role="feed"]');
    const articles = feed ? feed.querySelectorAll('[role="article"]').length : 0;
    if (feed && articles > 0) return "list";
    if (noResultsMessage()) return "empty";
    const main = kit.find('[role="main"]');
    const heading = main ? main.querySelector("h1") : null;
    if (heading && (!feed || articles === 0)) return "place";
    await kit.sleep(200);
  }
  return "unknown";
}

async function waitFor(check, milliseconds) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline && kit.timeLeft() > 800) {
    if (check()) return true;
    await kit.sleep(200);
  }
  return false;
}

function ariaPrefixed(main, prefix) {
  const pattern = new RegExp("^" + prefix + ":\\s*", "i");
  const element = Array.from(main.querySelectorAll("[aria-label]")).find((candidate) =>
    pattern.test(candidate.getAttribute("aria-label") || "")
  );
  if (!element) return null;
  const value = clean((element.getAttribute("aria-label") || "").replace(pattern, ""));
  return value || null;
}

function ratingInfo(main) {
  let rating = null;
  let reviewCount = null;
  for (const element of Array.from(main.querySelectorAll('[role="img"][aria-label]'))) {
    const label = element.getAttribute("aria-label") || "";
    const match = label.match(/^([\d.,]+)\s*stars?\b/i);
    if (!match) continue;
    const parsed = parseFloat(match[1].replace(",", "."));
    if (Number.isFinite(parsed)) rating = parsed;
    const countMatch = label.match(/([\d.,]+)\s*Reviews?\b/i);
    if (countMatch) reviewCount = numberFrom(countMatch[1]);
    break;
  }
  if (reviewCount === null) {
    const reviewElement = Array.from(main.querySelectorAll("[aria-label]")).find((element) =>
      /^[\d.,]+\s+Reviews?$/i.test((element.getAttribute("aria-label") || "").trim())
    );
    if (reviewElement) reviewCount = numberFrom(reviewElement.getAttribute("aria-label"));
  }
  return { rating, reviewCount };
}

function websiteOf(main) {
  const links = Array.from(main.querySelectorAll("a[href]"));
  const siteLink =
    links.find((link) => /^Website:\s*/i.test(link.getAttribute("aria-label") || "")) ||
    links.find((link) => /^Open website$/i.test(link.getAttribute("aria-label") || ""));
  if (siteLink) {
    const href = siteLink.getAttribute("href") || "";
    if (href) {
      try {
        const absolute = new URL(href, location.origin);
        if (/(^|\.)google\.com$/i.test(absolute.hostname) && absolute.pathname === "/url" && absolute.searchParams.get("q")) {
          return absolute.searchParams.get("q");
        }
        return absolute.href;
      } catch (error) {
        return href;
      }
    }
  }
  return ariaPrefixed(main, "Website");
}

// The price in the place's own header (name, rating, category) only: reviews and nearby places show prices too.
function priceLevelOf(main) {
  const heading = main.querySelector("h1");
  const category = main.querySelector('button[jsaction*=".category"]');
  let header = heading;
  while (header && header !== main && !(category && header.contains(category))) header = header.parentElement;
  if (!header || header === main) return null;
  for (const leaf of header.querySelectorAll("*")) {
    if (leaf.children.length || heading.contains(leaf)) continue;
    const match = clean(leaf.textContent).match(/^·?\s*(\${1,4}|\$[\d,]+(?:\s*[–-]\s*\$?[\d,]+|\+)?)(?:\s+per person)?\s*·?$/i);
    if (match) return match[1];
  }
  return null;
}

function hoursRows(main) {
  const rows = [];
  for (const row of Array.from(main.querySelectorAll("table tr"))) {
    if (row.getAttribute("role") === "img") continue;
    const cells = Array.from(row.querySelectorAll("td"));
    if (cells.length < 2) continue;
    const day = clean(kit.text(cells[0]));
    const hours = clean(kit.text(cells[1]));
    if (!day || !hours) continue;
    rows.push({ day, hours });
  }
  return rows;
}

function hoursControlOf(main) {
  return Array.from(main.querySelectorAll('[jsaction*="openhours"]')).find(
    (element) => /dropdown/i.test(element.getAttribute("jsaction") || "") || element.hasAttribute("aria-expanded")
  );
}

const state = await waitForPlaceState();
if (state === "list") {
  throw new Error("That search opened a list of places, not one place: use search-places or give a more specific name and address.");
}
if (state === "empty") {
  throw new Error("Google Maps couldn't find that place. " + noResultsMessage());
}
if (state !== "place") {
  throw new Error("The Google Maps place page didn't load.");
}

await waitFor(() => {
  const main = kit.find('[role="main"]');
  return Boolean(main && (main.querySelector("h1") || main.getAttribute("aria-label")));
}, 8000);

const main = kit.find('[role="main"]') || document.body;
const name =
  clean(kit.text(main.querySelector("h1"))) || clean(main.getAttribute("aria-label") || "") || "";
const categoryButton = main.querySelector('button[jsaction*=".category"]');
const category = categoryButton ? clean(kit.text(categoryButton)) || null : null;
const { rating, reviewCount } = ratingInfo(main);
const address = ariaPrefixed(main, "Address");
const phone = ariaPrefixed(main, "Phone");
const website = websiteOf(main);
const plusCode = ariaPrefixed(main, "Plus code");
const priceLevel = priceLevelOf(main);

let openState = null;
let hours = [];
const hoursControl = hoursControlOf(main);
if (hoursControl) {
  openState = clean(kit.text(hoursControl)) || null;
  if (hoursControl.getAttribute("aria-expanded") !== "true") {
    hoursControl.click();
    await waitFor(() => hoursRows(main).length > 0, 5000);
  }
  hours = hoursRows(main);
} else {
  hours = hoursRows(main);
}

const hasReviewsTab = Array.from(document.querySelectorAll('[role="tab"]')).some((tab) =>
  /^Reviews\b/i.test((tab.getAttribute("aria-label") || tab.innerText || "").trim())
);

let link = location.href;
if (!/\/maps\/place\//.test(link)) {
  const query = [name, address].filter(Boolean).join(", ");
  link = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
}

const result = {
  name,
  category,
  rating,
  reviewCount,
  priceLevel,
  address,
  phone,
  website,
  plusCode,
  hours,
  openState,
  link,
};

const missing = [];
if (!address) missing.push("address");
if (!phone) missing.push("phone");
if (!website) missing.push("website");
if (rating === null) missing.push("rating");
if (reviewCount === null) missing.push("review count");
if (!category) missing.push("category");
if (!priceLevel) missing.push("price level");
if (!plusCode) missing.push("plus code");
if (!openState) missing.push("open state");
if (!hours.length) missing.push("opening hours");

const notes = [];
if (missing.length) notes.push("Not shown on the page: " + missing.join(", ") + ".");
if (hours.length > 0 && hours.length < 7) {
  notes.push("Opening hours show only " + hours.length + " day" + (hours.length === 1 ? "" : "s") + ".");
}
if (!hasReviewsTab && hours.length <= 1) {
  notes.push("Google Maps showed its limited headless view, which omits the Reviews tab, review counts, price level and the other days' hours.");
}
if (notes.length) result.note = notes.join(" ");
return result;
