// Lists the latest LinkedIn notifications. Opening this page clears the unread count on LinkedIn's bell; that is
// LinkedIn's doing and can't be avoided. It opens none of them and presses no button in them.
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const isShown = (element) => element.getClientRects().length > 0;
// LinkedIn asks for a sign-in or a security check on pages of their own: stop there, that is the user's to do.
function stopIfBlocked() {
  if (/^\/(login|uas|authwall|checkpoint)/.test(location.pathname)) {
    throw new Error("LinkedIn wants a sign-in or a security check: do that yourself in the browser, then run again.");
  }
}
stopIfBlocked();
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 20, 50));
const AGE = /^\d+\s?(s|m|h|d|w|mo|y|yr)$/i;
const list = () => document.querySelector('main [data-testid="lazy-column"]');
// Each notification has its own menu button and its age: the smallest part of the list that holds both.
function shownNotifications() {
  if (!list()) return [];
  const ages = Array.from(list().querySelectorAll("span, p, time")).filter((element) => !element.children.length && AGE.test(clean(element.textContent)));
  const found = [];
  for (const age of ages) {
    let item = age;
    while (item && item !== list() && !item.querySelector("a[href], strong")) item = item.parentElement;
    while (item && item.parentElement && item.parentElement !== list()) {
      const others = Array.from(item.parentElement.querySelectorAll("span, p, time")).filter((element) => !element.children.length && AGE.test(clean(element.textContent)));
      if (others.length > 1) break;
      item = item.parentElement;
    }
    if (item && !found.some((other) => other.item === item)) found.push({ item, when: clean(age.textContent) });
  }
  return found;
}
const seen = new Map();
function collect() {
  for (const { item, when } of shownNotifications()) {
    const buttons = new Set(Array.from(item.querySelectorAll("button")).map((button) => clean(button.innerText)).filter(Boolean));
    const lines = item.innerText.split("\n").map(clean).filter((line) => line && line !== when && line !== "·" && !buttons.has(line));
    const text = lines.filter((line, index) => lines.indexOf(line) === index).join("\n");
    // The link that covers the whole notification has no text of its own; otherwise take the last one.
    const links = Array.from(item.querySelectorAll("a[href]"));
    const link = links.find((candidate) => !clean(candidate.innerText) && !candidate.querySelector("img, figure")) || links[links.length - 1];
    const href = link ? new URL(link.getAttribute("href"), location.origin).href : "";
    const key = text + "|" + href.split("?")[0];
    if (text && !seen.has(key)) seen.set(key, { text, when, link: href });
  }
}
await kit.waitFor("main", 20000);
let since = Date.now();
let ended = false;
while (seen.size < LIMIT && kit.timeLeft() > 5000) {
  stopIfBlocked();
  const before = seen.size;
  collect();
  if (seen.size !== before) since = Date.now();
  else if (Date.now() - since > (seen.size ? 5000 : 12000)) { ended = true; break; }
  const items = shownNotifications();
  if (items.length && seen.size < LIMIT) items[items.length - 1].item.scrollIntoView({ block: "end" });
  await kit.sleep(700);
}
const notifications = Array.from(seen.values()).slice(0, LIMIT);
const result = { count: notifications.length, notifications };
if (!notifications.length) result.note = "no notifications were found; LinkedIn shows: " + clean(document.querySelector("main").innerText).slice(0, 160);
else if (!ended) result.note = "only the latest " + notifications.length + " are included; there may be more";
else result.note = "these are the ones LinkedIn loaded; older ones may need its own button for more";
return result;
