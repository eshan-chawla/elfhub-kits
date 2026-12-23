// Lists the channels and direct messages in Slack's sidebar, by section: name, kind, unread
// flag, mention count and a link. Read-only: it only scrolls the sidebar, so nothing is
// opened or marked as read.
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 500, 500));

const SIDEBAR = ".p-channel_sidebar";
const SCROLLER = ".p-channel_sidebar .c-virtual_list__scroll_container";
const ROW = ".p-channel_sidebar .c-virtual_list__item";
const CONVERSATION_KEY = /^[CDG][A-Z0-9]{8,}$/;

function rowPosition(row) {
  const style = row.getAttribute("style") || "";
  const found = style.match(/translateY\(([\d.]+)px\)/);
  return found ? Number(found[1]) : null;
}

function sweepSidebar(into) {
  for (const row of kit.findAll(ROW)) {
    const key = row.getAttribute("data-item-key") || "";
    if (!key) continue;
    const position = rowPosition(row);
    if (position === null) continue;
    if (!into.has(key) || position < into.get(key).position) into.set(key, { key, position, row });
  }
}

function kindOf(row, section) {
  const key = row.getAttribute("data-item-key") || "";
  const icon = row.querySelector("[data-sidebar-channel-icon]");
  const iconKind = icon ? String(icon.getAttribute("data-sidebar-channel-icon") || "").toLowerCase() : "";
  const hasAvatar = Boolean(row.querySelector("img"));
  if (/^app/.test(section || "") || iconKind === "app") return "app";
  if (/private|lock/.test(iconKind)) return "private channel";
  if (/mpim|group/.test(iconKind)) return "group";
  if (/^im$|dm|direct/.test(iconKind)) return "direct message";
  if (iconKind === "channel") return "channel";
  if (/^D/.test(key)) return "direct message";
  if (/^G/.test(key)) return hasAvatar ? "group" : "private channel";
  return "channel";
}

function unreadOf(row) {
  const link = row.querySelector(".p-channel_sidebar__channel") || row;
  const classes = String(link.className || "") + " " + String(row.className || "");
  let unread = /(^|\s|--)unread(\s|$|--)/i.test(classes) || /mentions?(\s|$|--)/i.test(classes);
  let mentions = 0;
  const badge = row.querySelector('[class*="badge"], [class*="mention"]');
  if (badge) {
    const digits = kit.text(badge).replace(/[^0-9]/g, "");
    mentions = digits ? Number(digits) : 0;
    if (mentions > 0) unread = true;
  }
  const name = row.querySelector(".p-channel_sidebar__name");
  if (!unread && name && !badge) {
    const weight = String(window.getComputedStyle(name).fontWeight || "");
    if (weight === "bold" || Number(weight) >= 600) unread = true;
  }
  return { unread, mentions };
}

// The app takes a while to draw. Wait for its shell, then for the sidebar; the sidebar only
// exists in the channel view, so from the DMs, Activity or search views, go Home first.
const home = await kit.waitFor('[data-qa="tab_rail_home_button"]', 30000);
if (!kit.find(SIDEBAR)) {
  home.click();
  await kit.waitFor(SIDEBAR, 15000);
}
const scroller = await kit.waitFor(SCROLLER, 15000);

// Slack's sidebar is a virtual list: it keeps only rows near the screen and drops them again.
// Collect row by row, by its key, while scrolling to the real end.
const collected = new Map();
sweepSidebar(collected);
const conversationCount = () => Array.from(collected.keys()).filter((key) => CONVERSATION_KEY.test(key)).length;
let quietRounds = 0;
let reachedEnd = false;
let limitHit = false;
while (quietRounds < 3 && kit.timeLeft() > 4000 && collected.size < 5000) {
  const before = collected.size;
  const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
  if (conversationCount() >= LIMIT && !atBottom) { limitHit = true; break; }
  if (atBottom) {
    quietRounds += 1;
    if (quietRounds >= 3) { reachedEnd = true; break; }
    scroller.scrollTop = scroller.scrollHeight;
  } else {
    scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.round(scroller.clientHeight * 0.8));
  }
  await kit.sleep(500);
  sweepSidebar(collected);
  if (collected.size > before) quietRounds = 0;
}

// Order by where the page puts each row, and split rows into sections.
const rows = Array.from(collected.values()).sort((a, b) => a.position - b.position);
const teamId = (location.pathname.split("/")[2] || "");
if (!/^T[A-Z0-9]+$/i.test(teamId)) throw new Error("Couldn't tell which workspace is open: are you signed in to Slack?");

const sections = [];
let currentSection = "";
const items = [];
const collapsed = [];
for (const entry of rows) {
  const key = entry.key;
  if (/^sectionHeading/i.test(key)) {
    const label = entry.row.getAttribute("aria-label") || kit.text(entry.row.querySelector('[class*="section_heading"], h1, h2')) || "";
    currentSection = label.trim();
    const expanded = entry.row.getAttribute("aria-expanded") !== "false";
    sections.push(currentSection);
    if (!expanded) collapsed.push(currentSection);
    continue;
  }
  if (!CONVERSATION_KEY.test(key)) continue; // Threads, Huddles, "Add channels" buttons, banners…
  if (items.length >= LIMIT) continue;
  const row = entry.row;
  const nameElement = row.querySelector(".p-channel_sidebar__name");
  const name = nameElement ? kit.text(nameElement) : kit.text(row);
  const { unread, mentions } = unreadOf(row);
  items.push({
    name,
    kind: kindOf(row, currentSection),
    section: currentSection,
    unread,
    mentions,
    channelId: key,
    link: new URL("/client/" + teamId + "/" + key, location.origin).href,
  });
}

if (!items.length && !sections.length) {
  throw new Error("The sidebar looks empty: Slack may still be loading. Run again once it has drawn.");
}

const result = { count: items.length, sections, items };
const notes = [];
if (limitHit) notes.push("list may be incomplete: stopped at the limit of " + LIMIT + " conversations");
else if (!reachedEnd) notes.push("list may be incomplete: stopped scrolling before the end of the sidebar");
if (collapsed.length) notes.push("collapsed sections were skipped: " + collapsed.join(", "));
if (notes.length) result.note = notes.join("; ");
return result;
