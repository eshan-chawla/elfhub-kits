// Searches Google Maps and returns place results, leaving out sponsored ones.
const limit = Math.max(1, Math.floor(Number(kit.inputs.limit) || 20));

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

function ratingAndReviews(label) {
  const match = String(label || "").match(/^([\d.,]+)\s*stars?\b/i);
  if (!match) return { rating: null, reviewCount: null };
  const rating = parseFloat(match[1].replace(",", "."));
  const countMatch = String(label || "").match(/([\d.,]+)\s*Reviews?\b/i);
  return {
    rating: Number.isFinite(rating) ? rating : null,
    reviewCount: countMatch ? numberFrom(countMatch[1]) : null,
  };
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

function endOfListShown() {
  return /You've reached the end of the list\.?/i.test(pageText());
}

function isSponsored(article) {
  return /(^|\n)\s*Sponsored\s*(\n|$)/i.test(article.innerText || "") || /\bSponsored\b/.test(kit.text(article));
}

function placeFromArticle(article) {
  const linkElement = article.querySelector('a[href*="/maps/place/"]');
  const href = linkElement ? linkElement.getAttribute("href") : "";
  const link = href ? new URL(href, location.origin).href : "";
  const name =
    clean(linkElement ? linkElement.getAttribute("aria-label") : "") ||
    clean(linkElement ? kit.text(linkElement) : "") ||
    "";
  let rating = null;
  let reviewCount = null;
  const ratingElement = Array.from(article.querySelectorAll('[role="img"][aria-label]')).find((element) =>
    /^[\d.,]+\s*stars?\b/i.test(element.getAttribute("aria-label") || "")
  );
  if (ratingElement) {
    const parsed = ratingAndReviews(ratingElement.getAttribute("aria-label"));
    rating = parsed.rating;
    reviewCount = parsed.reviewCount;
  }

  const lines = (article.innerText || "").split("\n").map(clean).filter(Boolean);
  const infoLine = lines.find(
    (line) => line.includes("·") && !/^(Open|Closed|Closes|Opens|Temporarily closed)\b/i.test(line)
  );
  let category = null;
  let address = null;
  if (infoLine) {
    const parts = infoLine.split("·").map(clean).filter(Boolean);
    if (parts.length) {
      category = parts[0] || null;
      const rest = parts.slice(1).filter((part) => !/^\$[\d$–\-+,.\s]*$/.test(part));
      address = rest.length ? rest[rest.length - 1] : null;
    }
  }
  const openLine = lines.find((line) => /^(Open|Closed|Closes|Opens|Temporarily closed)\b/i.test(line));
  let openState = null;
  if (openLine) {
    const segments = openLine.split("·").map(clean).filter(Boolean);
    const kept = segments.filter((segment) => !/^[\d()+\-.\s]+$/.test(segment));
    openState = kept.length ? kept.join(" · ") : openLine;
  }
  return { name, rating, reviewCount, category, address, openState, link };
}

function collectPlaces() {
  const feed = kit.find('[role="feed"]');
  if (!feed) return { places: [], sponsored: 0, seen: 0, articles: 0 };
  const articles = Array.from(feed.querySelectorAll('[role="article"]'));
  const seen = new Set();
  const sponsoredKeys = new Set();
  const places = [];
  for (const article of articles) {
    const linkElement = article.querySelector('a[href*="/maps/place/"]');
    const href = linkElement ? linkElement.getAttribute("href") : "";
    let key = kit.text(article);
    if (href) {
      try {
        key = new URL(href, location.origin).pathname;
      } catch (error) {
        key = href;
      }
    }
    if (isSponsored(article)) {
      sponsoredKeys.add(key);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    places.push(placeFromArticle(article));
  }
  return { places, sponsored: sponsoredKeys.size, seen: seen.size, articles: articles.length };
}

async function waitForListState() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && kit.timeLeft() > 1000) {
    const feed = kit.find('[role="feed"]');
    const articles = feed ? feed.querySelectorAll('[role="article"]').length : 0;
    if (feed && articles > 0) return "list";
    if (noResultsMessage()) return "empty";
    const main = kit.find('[role="main"]');
    const heading = main ? main.querySelector("h1") : null;
    if (heading && !feed) return "place";
    if (feed && articles === 0 && endOfListShown()) return "empty";
    await kit.sleep(200);
  }
  return "unknown";
}

function placeSummaryFromPlacePage() {
  const main = kit.find('[role="main"]') || document.body;
  const heading = main.querySelector("h1");
  const name = clean(heading ? kit.text(heading) : main.getAttribute("aria-label") || "");
  let rating = null;
  let reviewCount = null;
  for (const element of Array.from(main.querySelectorAll('[role="img"][aria-label]'))) {
    const label = element.getAttribute("aria-label") || "";
    const parsed = ratingAndReviews(label);
    if (parsed.rating !== null) {
      rating = parsed.rating;
      if (parsed.reviewCount !== null) reviewCount = parsed.reviewCount;
      break;
    }
  }
  if (reviewCount === null) {
    const reviewElement = Array.from(main.querySelectorAll("[aria-label]")).find((element) =>
      /^[\d.,]+\s+Reviews?$/i.test((element.getAttribute("aria-label") || "").trim())
    );
    if (reviewElement) reviewCount = numberFrom(reviewElement.getAttribute("aria-label"));
  }
  const categoryButton = main.querySelector('button[jsaction*=".category"]');
  const category = categoryButton ? clean(kit.text(categoryButton)) || null : null;
  const addressElement = Array.from(main.querySelectorAll("[aria-label]")).find((element) =>
    /^Address:\s*/i.test(element.getAttribute("aria-label") || "")
  );
  const address = addressElement
    ? clean((addressElement.getAttribute("aria-label") || "").replace(/^Address:\s*/i, "")) || null
    : null;
  const hoursControl = Array.from(main.querySelectorAll('[jsaction*="openhours"]')).find(
    (element) => /dropdown/i.test(element.getAttribute("jsaction") || "") || element.hasAttribute("aria-expanded")
  );
  const openState = hoursControl ? clean(kit.text(hoursControl)) || null : null;
  let link = location.href;
  if (!/\/maps\/place\//.test(link)) {
    const query = [name, address].filter(Boolean).join(", ");
    link = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
  }
  return { name, rating, reviewCount, category, address, openState, link };
}

function missingFieldNote(places, prefix) {
  const missing = new Set();
  for (const place of places) {
    for (const field of ["name", "rating", "reviewCount", "category", "address", "openState", "link"]) {
      if (place[field] === null || place[field] === "") missing.add(field);
    }
  }
  if (!missing.size) return "";
  const labels = {
    name: "name",
    rating: "rating",
    reviewCount: "review count",
    category: "category",
    address: "address",
    openState: "open state",
    link: "link",
  };
  return (prefix ? prefix + " " : "") + "Not shown for some places: " + Array.from(missing).map((field) => labels[field]).join(", ") + ".";
}

const state = await waitForListState();
const notes = [];

if (state === "empty") {
  const message = noResultsMessage() || "Google Maps didn't list any results.";
  return { count: 0, places: [], note: message };
}
if (state === "place") {
  const place = placeSummaryFromPlacePage();
  const missingNote = missingFieldNote([place], "Query opened one place directly.");
  if (missingNote) notes.push(missingNote);
  const result = { count: 1, places: [place] };
  if (notes.length) result.note = notes.join(" ");
  return result;
}
if (state !== "list") {
  if (noResultsMessage()) return { count: 0, places: [], note: noResultsMessage() };
  throw new Error("The Google Maps search results didn't appear.");
}

let loaded = collectPlaces();
for (let stable = 0; stable < 3 && loaded.articles > 0; ) {
  const before = loaded.articles;
  await kit.sleep(200);
  loaded = collectPlaces();
  stable = loaded.articles === before ? stable + 1 : 0;
}
let reachedEnd = endOfListShown();
let quietRounds = 0;
while (!reachedEnd && loaded.places.length <= limit && kit.timeLeft() > 4000) {
  const feed = kit.find('[role="feed"]');
  if (!feed) break;
  const beforePlaces = loaded.places.length;
  const beforeArticles = loaded.articles || 0;
  feed.scrollTop = Math.max(0, feed.scrollTop - 200);
  await kit.sleep(100);
  feed.scrollTop = feed.scrollHeight;
  let grew = false;
  for (let wait = 0; wait < 15; wait += 1) {
    await kit.sleep(200);
    const next = collectPlaces();
    if (endOfListShown()) {
      reachedEnd = true;
      loaded = next;
      break;
    }
    if (next.places.length > beforePlaces || next.articles > beforeArticles) {
      loaded = next;
      grew = true;
      break;
    }
  }
  if (reachedEnd) break;
  if (grew) {
    quietRounds = 0;
  } else {
    quietRounds += 1;
    if (quietRounds >= 6) break;
  }
  if (loaded.places.length > limit) break;
}
loaded = collectPlaces();
if (endOfListShown()) reachedEnd = true;

if (!loaded.places.length && loaded.sponsored === 0) {
  const message = noResultsMessage();
  if (message) return { count: 0, places: [], note: message };
  throw new Error("The Google Maps search results didn't contain any places.");
}

const returned = loaded.places.slice(0, limit);
const result = { count: returned.length, places: returned };
if (reachedEnd) result.pageTotal = loaded.places.length;
if (loaded.sponsored > 0) {
  notes.push("Excluded " + loaded.sponsored + " sponsored result" + (loaded.sponsored === 1 ? "" : "s") + ".");
}
if (loaded.places.length > limit) {
  if (reachedEnd) {
    notes.push("Showing " + limit + " of " + loaded.places.length + " results.");
  } else {
    notes.push("Showing the first " + limit + " results; more results exist.");
  }
} else if (!reachedEnd) {
  notes.push("List may be incomplete: stopped before the page's end-of-list marker after " + loaded.places.length + " results.");
}
const missingNote = missingFieldNote(returned, "");
if (missingNote) notes.push(missingNote);
if (notes.length) result.note = notes.join(" ");
return result;
