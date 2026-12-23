// Searches Slack with its own search and lists what it finds, in Slack's order: author, channel,
// time, text, a link, and Slack's own total. The search box is the ONLY place this kit ever
// types; it checks the box is focused before typing a single key, and never opens a result,
// so nothing is marked as read.
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 25, 200));
const QUERY = String(kit.inputs.query || "").trim();
if (!QUERY) throw new Error("query is required: what to search Slack for");

const SIDEBAR = ".p-channel_sidebar";

// The app takes a while to draw. Wait for its shell; from the DMs, Activity or search views,
// go Home first so the flow below starts from the channel view.
const home = await kit.waitFor('[data-qa="tab_rail_home_button"]', 30000);
if (!kit.find(SIDEBAR)) {
  home.click();
  await kit.waitFor(SIDEBAR, 15000);
  await kit.sleep(1500); // let the view settle: a search box opened too early closes again
}

// Results of an earlier search may still be on screen: leave them, so they can't be taken for this one's.
if (kit.find('[data-qa="search_view"]')) {
  home.click();
  for (let attempt = 0; attempt < 20 && kit.find('[data-qa="search_view"]'); attempt += 1) await kit.sleep(300);
  if (kit.find('[data-qa="search_view"]')) throw new Error("An earlier Slack search is still open: close it and run again.");
  await kit.sleep(1000);
}

// Open the search box with Slack's own top-bar button.
const searchButton = await kit.waitFor('[data-qa="top_nav_search"]', 15000);

// Open the box and type the query, and CHECK every step. The app can still be settling after
// the view switch above, which closes the box again — when that happens, open it once more.
let editable = null;
for (let attempt = 0; attempt < 3 && !(editable && editable.isConnected && boxOk()); attempt += 1) {
  if (attempt > 0) await kit.sleep(900);
  searchButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  searchButton.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  searchButton.click();
  const holder = await kit.waitFor('[data-qa="focusable_search_input"]', 8000).catch(() => null);
  if (!holder) continue;
  // Put away any onboarding tip that steals the focus, then focus the box and CHECK it's focused.
  const coachmark = kit.find('[data-qa="coachmark-close-button"]');
  if (coachmark) coachmark.click();
  editable = holder.matches("[contenteditable='true']") ? holder : holder.querySelector("[contenteditable='true']");
  if (!editable) continue;
  editable.focus();
  if (document.activeElement !== editable) continue;
  // Type the query — this is the only typing the kit does. (Select-all + insertText replaces
  // whatever the box holds, in one step, in the box's own editor.)
  document.execCommand("selectAll");
  document.execCommand("insertText", false, QUERY);
  await kit.sleep(700);
  if (boxText() !== QUERY) {
    // The focus can be stolen mid-way: put it back and replace again.
    if (editable.isConnected) editable.focus();
    if (document.activeElement === editable) {
      document.execCommand("selectAll");
      document.execCommand("insertText", false, QUERY);
    }
    await kit.sleep(500);
  }
}
function boxText() { return (editable ? editable.innerText : "").trim(); }
function boxOk() { return boxText() === QUERY; }
if (!editable || !editable.isConnected) {
  throw new Error("Slack's search box didn't appear. Run again, or open it by hand and run again.");
}
if (!boxOk()) {
  throw new Error("Slack's search box couldn't be focused, so nothing was typed. Open it by hand and run again.");
}

// Press Enter, as a person would, and wait for Slack's own search view. An onboarding tip can
// appear late and swallow the key, so put it away first and try the key twice.
function pressEnter() {
  editable.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  editable.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
}
const lateCoachmark = kit.find('[data-qa="coachmark-close-button"]');
if (lateCoachmark) { lateCoachmark.click(); editable.focus(); }
pressEnter();
let view = null;
for (let attempt = 0; attempt < 16 && !view; attempt += 1) {
  await kit.sleep(500);
  view = kit.find('[data-qa="search_view"]');
  if (!view && attempt === 8 && boxText() === QUERY) {
    const tip = kit.find('[data-qa="coachmark-close-button"]');
    if (tip) { tip.click(); editable.focus(); }
    pressEnter();
  }
}
if (!view) throw new Error("Slack's search view didn't open. Run again, or search by hand and run again with the results open.");

// Wait for the view to settle: results, or Slack's own empty message.
let settled = false;
let sawEmptyState = false;
for (let attempt = 0; attempt < 30; attempt += 1) {
  const settleView = kit.find('[data-qa="search_view"]');
  const items = settleView ? settleView.querySelectorAll('[data-qa="message_container"]').length : 0;
  const empty = Boolean(settleView && settleView.querySelector('[data-qa="empty_state_wrapper"]'));
  if (items > 0 || empty) { settled = true; if (empty) sawEmptyState = true; break; }
  await kit.sleep(600);
}
if (!settled) throw new Error("Slack's search didn't finish. Run again, or search by hand and run again with the results open.");

// Slack's own total, when it shows one ("N results for …").
const resultsView = view;
let totalMatches = null;
for (const line of Array.from(resultsView.querySelectorAll("h1, h2, h3, h4, [role='heading'], p, [data-qa*='result']")).slice(0, 30)) {
  const found = (kit.text(line).match(/([\d,]+)\s+results?\b/i) || [])[1];
  if (found) { totalMatches = Number(found.replace(/,/g, "")); break; }
}
if (totalMatches === null && sawEmptyState) totalMatches = 0;

// Slack removes results once they are off screen, so each one is read while it is there.
const scroller = resultsView.querySelector(".c-virtual_list__scroll_container");
const collected = new Map();
function readResult(itemRow) {
  const sender = itemRow.querySelector('[data-qa="message_sender_name"]');
  const textElement = itemRow.querySelector('[data-qa="message-text"]') || itemRow.querySelector('[data-qa="message_content"]') || itemRow;
  const timeShown = itemRow.querySelector("a.c-timestamp, [data-qa='timestamp_label'], [class*='timestamp']");
  const channelElement = itemRow.querySelector('[data-qa*="channel_name"], [class*="search_result" i] [class*="channel" i], a[href*="/archives/"]:not(.c-timestamp)');
  const permalink = itemRow.querySelector("a.c-timestamp[href]");
  const holder = itemRow.querySelector("[data-msg-ts]");
  const fromLink = permalink ? (permalink.getAttribute("href") || "").match(/p(\d{10})\d{6}\b/) : null;
  const seconds = holder ? Number((holder.getAttribute("data-msg-ts") || "").split(".")[0]) : fromLink ? Number(fromLink[1]) : 0;
  return {
    author: sender ? kit.text(sender) : "",
    channel: channelElement ? kit.text(channelElement) : "",
    time: seconds ? new Date(seconds * 1000).toISOString() : "",
    timeShown: timeShown ? kit.text(timeShown) : "",
    text: String(textElement.innerText || textElement.textContent || "").replace(/[ \t\u00a0]+/g, " ").replace(/\n{3,}/g, "\n\n").trim(),
    link: permalink ? new URL(permalink.getAttribute("href"), location.origin).href : "",
  };
}
function sweep() {
  for (const itemRow of (scroller || resultsView).querySelectorAll(".c-virtual_list__item")) {
    if (!itemRow.querySelector('[data-qa="message_container"]')) continue;
    const found = readResult(itemRow);
    const identity = found.link || itemRow.getAttribute("data-item-key") || found.author + "|" + found.time + "|" + found.text;
    if (!collected.has(identity)) collected.set(identity, found);
  }
}
sweep();
let quietRounds = 0;
while (scroller && quietRounds < 4 && collected.size < LIMIT && kit.timeLeft() > 5000) {
  const before = collected.size;
  scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.round(scroller.clientHeight * 0.7));
  await kit.sleep(500);
  sweep();
  const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
  quietRounds = atBottom && collected.size === before ? quietRounds + 1 : 0;
}
const results = Array.from(collected.values()).slice(0, LIMIT);

const notes = [];
if (sawEmptyState) notes.push("Slack shows its own no-results message for this query");
if (totalMatches === null) notes.push("Slack didn't show a total for this search, so there may be more matches than these");
else if (results.length < totalMatches) notes.push("returned " + results.length + " of " + totalMatches + " matches" + (collected.size >= LIMIT ? " (stopped at the limit of " + LIMIT + ")" : ""));

const result = {
  query: QUERY,
  totalMatches,
  count: results.length,
  results,
};
if (notes.length) result.note = notes.join("; ");

// A host refuses results over 64,000 characters: drop the last results until it fits.
const noteBefore = result.note;
while (JSON.stringify(result).length > 63500 && result.results.length > 1) {
  result.results.pop();
  result.count = result.results.length;
  result.note = (noteBefore ? noteBefore + "; " : "") + "cut to fit the 64,000-character limit: the last results were left out";
}
return result;
