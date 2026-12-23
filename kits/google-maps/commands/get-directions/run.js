// Gets routes and the first route's steps from Google Maps directions.
const MODE_LABELS = { driving: "Driving", transit: "Transit", walking: "Walking", cycling: "Cycling" };
const modeInput = String(kit.inputs.mode || "driving").toLowerCase();
const modeLabel = MODE_LABELS[modeInput];
if (!modeLabel) throw new Error("Unknown travel mode: " + modeInput);

function clean(value) {
  return String(value || "")
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function waitFor(check, milliseconds) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline && kit.timeLeft() > 800) {
    if (check()) return true;
    await kit.sleep(200);
  }
  return false;
}

function inputFor(prefix) {
  return (
    Array.from(document.querySelectorAll("input")).find((input) =>
      (input.getAttribute("aria-label") || "").startsWith(prefix)
    ) || null
  );
}

function notFoundMessage() {
  const text = kit.text(document.body);
  if (!/can't find|Make sure your search is spelled correctly/i.test(text)) return "";
  const lines = (document.body.innerText || "").split("\n").map(clean).filter(Boolean);
  const found = lines.find((line) => /can't find/i.test(line));
  const hint = lines.find((line) => /Make sure your search is spelled correctly/i.test(line));
  return [found, hint].filter(Boolean).join(" ");
}

function settledName(input, prefix) {
  if (!input) return "";
  const value = clean(input.value);
  if (value) return value;
  const label = input.getAttribute("aria-label") || "";
  return clean(label.replace(new RegExp("^" + prefix + "\\s*", "i"), ""));
}

function modeButton(label) {
  return (
    Array.from(document.querySelectorAll('button[role="radio"]')).find((button) => {
      const icon = button.querySelector('[role="img"][aria-label]');
      return icon && icon.getAttribute("aria-label") === label;
    }) || null
  );
}

function routeCards() {
  const groups = new Map();
  for (const element of kit.findAll("[data-trip-index]")) {
    const index = element.getAttribute("data-trip-index");
    if (!groups.has(index)) groups.set(index, []);
    groups.get(index).push(element);
  }
  const cards = [];
  for (const [index, elements] of groups) {
    const inner = elements.find((element) => !element.querySelector("[data-trip-index]")) || elements[elements.length - 1];
    const outer =
      elements.find((element) => element !== inner && element.contains(inner)) ||
      elements.find((element) => element !== inner) ||
      inner;
    cards.push({ index: Number(index), inner, outer });
  }
  cards.sort((left, right) => left.index - right.index);
  return cards;
}

function iconLabel(card) {
  const icon = card.inner.querySelector('[role="img"][aria-label]');
  return icon ? icon.getAttribute("aria-label") || "" : "";
}

function parseRoute(card) {
  const inner = card.inner;
  const kind = iconLabel(card) || modeLabel;
  const lines = (inner.innerText || "")
    .split("\n")
    .map(clean)
    .filter((line) => line && line !== "Details" && line !== "Preview");
  const duration = lines.length ? lines[0] : "";
  const distancePattern = /^\d+(?:[.,]\d+)?\s*(?:mi|miles?|km|kilometers?|kilometres?|m|meters?|metres?|ft|feet|yd|yards?)\b/i;
  const distanceIndex = lines.findIndex((line, index) => index > 0 && distancePattern.test(line));
  const distance = distanceIndex >= 0 ? lines[distanceIndex] : null;
  const heading = inner.querySelector("h1");
  const headingText = heading ? clean(kit.text(heading)) : "";
  let summary = "";
  let description = null;
  const looksLikeTime = /^\d{1,2}:\d{2}/.test(headingText);
  if (kind === "Transit" || looksLikeTime) {
    summary = lines.filter((line, index) => index > 0 && index !== distanceIndex).join(" · ");
  } else {
    summary = headingText || lines.find((line) => /^via\b/i.test(line)) || "";
    const extras = lines.filter((line, index) => index > 0 && index !== distanceIndex && line !== summary);
    if (extras.length) description = extras.join(" · ");
  }
  return { kind, duration, distance, summary, description };
}

function isVisible(element) {
  if (!element || !element.isConnected) return false;
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function parseStep(step) {
  const lines = (step.innerText || "")
    .split("\n")
    .map(clean)
    .filter(Boolean);
  const instructionElement =
    Array.from(step.querySelectorAll('[role="button"]')).find(
      (element) => !element.getAttribute("aria-label") && element.tagName === "DIV"
    ) || step.querySelector('[role="button"]');
  const instruction = clean(instructionElement ? instructionElement.innerText : "") || (lines[0] || "");
  const details = Array.from(step.querySelectorAll("h6")).map((heading) => clean(heading.innerText)).filter(Boolean);
  const detail = details.length ? details.join(" · ") : null;
  const remaining = lines.filter((line) => line !== instruction && !details.includes(line));
  const distancePattern = /^\d+(?:[.,]\d+)?\s*\S+/;
  let distance = null;
  for (let index = remaining.length - 1; index >= 0; index -= 1) {
    if (distancePattern.test(remaining[index])) {
      distance = remaining[index];
      break;
    }
  }
  return { instruction, detail, distance };
}

function parseTransitGroup(group) {
  const lines = (group.innerText || "")
    .split("\n")
    .map(clean)
    .filter(Boolean);
  if (!lines.length) return { instruction: "", detail: null, distance: null };
  const walkIndex = lines.findIndex((line) => /^Walk$/i.test(line));
  const aboutIndex = lines.findIndex((line) => /^About\b/i.test(line));
  if (walkIndex >= 0 || (lines.length === 2 && aboutIndex === 1)) {
    const instruction = walkIndex >= 0 ? lines[walkIndex] : lines[0];
    const detail = aboutIndex >= 0 ? lines[aboutIndex] : lines[1] || null;
    const distanceMatch = detail
      ? detail.match(/([\d.,]+\s*(?:ft|mi|km|m|yd|feet|miles?|meters?|metres?|kilometers?|kilometres?))\b/i)
      : null;
    return { instruction, detail, distance: distanceMatch ? distanceMatch[1] : null };
  }
  const stopsIndex = lines.findIndex((line) => /^\(\d+\s+stops?\)$/i.test(line));
  const instruction = (stopsIndex >= 0 ? lines.slice(0, stopsIndex + 1) : lines.slice(0, 5)).join(" · ");
  const stopId = lines.find((line) => /^·?\s*Stop ID/i.test(line));
  return { instruction, detail: stopId || null, distance: null };
}

let loaded = false;
let notFound = "";
const loadDeadline = Date.now() + 25000;
while (Date.now() < loadDeadline && kit.timeLeft() > 2000) {
  const start = inputFor("Starting point");
  const destination = inputFor("Destination");
  if (start && destination && modeButton(modeLabel) && routeCards().length > 0) {
    loaded = true;
    break;
  }
  notFound = notFoundMessage();
  if (notFound) break;
  await kit.sleep(200);
}
if (notFound) {
  throw new Error("Google Maps couldn't find one of the places: " + notFound);
}
if (!loaded) {
  throw new Error("Google Maps didn't load the directions for these places.");
}

const initialMode = modeButton(modeLabel);
if (!initialMode) {
  throw new Error("Google Maps didn't show the " + modeLabel + " travel mode option.");
}
if (initialMode.getAttribute("aria-checked") !== "true") {
  initialMode.click();
}
function noRouteMessage() {
  const match = (document.body.innerText || "").match(/Sorry, (?:we could not calculate|we can't|we couldn't|your search)[^\n]*/i);
  return match ? clean(match[0]) : "";
}
// The message for the previous mode can still be up right after switching: it counts once it has stayed 2 seconds.
let messageSince = 0;
const switched = await waitFor(() => {
  const chosen = modeButton(modeLabel);
  if (noRouteMessage() && chosen && chosen.getAttribute("aria-checked") === "true") {
    if (!messageSince) messageSince = Date.now();
    if (Date.now() - messageSince > 2000) return true;
  } else {
    messageSince = 0;
  }
  const button = modeButton(modeLabel);
  if (!button || button.getAttribute("aria-checked") !== "true") return false;
  const cards = routeCards();
  if (!cards.length) return false;
  return iconLabel(cards[0]) === modeLabel;
}, 15000);
if (messageSince && noRouteMessage()) throw new Error("Google Maps found no " + modeInput + " route: " + noRouteMessage());
if (!switched) {
  throw new Error("Google Maps didn't switch to " + modeInput + " directions: the mode wasn't applied.");
}

let settledFrom = settledName(inputFor("Starting point"), "Starting point");
let settledTo = settledName(inputFor("Destination"), "Destination");
await kit.sleep(1200);
const fromAgain = settledName(inputFor("Starting point"), "Starting point");
const toAgain = settledName(inputFor("Destination"), "Destination");
if (fromAgain) settledFrom = fromAgain;
if (toAgain) settledTo = toAgain;
if (!settledFrom || !settledTo) {
  throw new Error("Google Maps didn't settle on both a starting point and a destination.");
}

let routes = [];
let previousSignature = "";
for (let attempt = 0; attempt < 5; attempt += 1) {
  routes = routeCards().map(parseRoute);
  const signature = JSON.stringify(routes);
  if (routes.length && signature === previousSignature) break;
  previousSignature = signature;
  await kit.sleep(400);
}
if (!routes.length) {
  throw new Error("Google Maps didn't offer any routes for these places in " + modeInput + " mode.");
}

const firstCard = routeCards()[0];
let detailsButton = Array.from(firstCard.outer.querySelectorAll("button")).find(
  (button) => clean(button.innerText) === "Details"
);
if (!detailsButton) {
  detailsButton = Array.from(document.querySelectorAll("button")).find(
    (button) => clean(button.innerText) === "Details"
  );
}

let steps = [];
const notes = [];
if (detailsButton) {
  detailsButton.click();
  const shown = await waitFor(() => {
    if (kit.findAll('[data-group-id^="transit_group_"]').length > 0) return true;
    return Array.from(document.querySelectorAll("[data-stepindex]")).length > 0;
  }, 15000);
  if (!shown) {
    throw new Error("The steps for the first route didn't appear after opening Details.");
  }
  const transitGroups = kit.findAll('[data-group-id^="transit_group_"]');
  if (transitGroups.length > 0) {
    steps = transitGroups.map(parseTransitGroup).filter((step) => step.instruction);
    notes.push("Transit steps are the route's walking and transit legs; collapsed turn-by-turn walking details and stop lists aren't included.");
  } else {
    // The full page has more than one main area, so the steps are looked up in the whole document.
    const allStepElements = () => Array.from(document.querySelectorAll("[data-stepindex]"));
    if (allStepElements().some((step) => !isVisible(step))) {
      const collapsedGroups = Array.from(document.querySelectorAll('[data-group-id^="group_"]')).filter((group) =>
        Array.from(group.querySelectorAll("[data-stepindex]")).some((step) => !isVisible(step))
      );
      for (const group of collapsedGroups) {
        const header = group.querySelector('[jsaction*="click"]') || group.querySelector('[role="button"]');
        if (header) {
          header.click();
          await kit.sleep(250);
        }
      }
      await waitFor(() => allStepElements().length > 0 && allStepElements().every(isVisible), 5000);
    }
    const visibleSteps = allStepElements().filter(isVisible);
    const hiddenCount = allStepElements().length - visibleSteps.length;
    steps = visibleSteps.map(parseStep).filter((step) => step.instruction);
    if (hiddenCount > 0) {
      notes.push(hiddenCount + " step" + (hiddenCount === 1 ? "" : "s") + " in collapsed sections weren't expanded.");
    }
  }
  if (!steps.length) {
    throw new Error("Google Maps didn't show any steps for the first route.");
  }
} else {
  notes.push("Google Maps didn't offer a Details view for the first route, so steps aren't included.");
}

const result = {
  mode: modeInput,
  from: settledFrom,
  to: settledTo,
  count: routes.length,
  routes,
  steps,
};
if (notes.length) result.note = notes.join(" ");
return result;
