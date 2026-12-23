// Reads the latest messages of one Slack channel or direct message, in time order: author,
// time, text, reactions, reply count, files and a link. Opening a channel in Slack MARKS IT
// AS READ — that is what this command does, by design. It never types, reacts or sends.
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 30, 200));

const SIDEBAR = ".p-channel_sidebar";
const SIDEBAR_SCROLLER = ".p-channel_sidebar .c-virtual_list__scroll_container";
const SIDEBAR_ROW = ".p-channel_sidebar .c-virtual_list__item";
const CONVERSATION_KEY = /^[CDG][A-Z0-9]{8,}$/;

function parseChannelId(value) {
  const found = String(value || "").match(/\b([CDG][A-Z0-9]{8,})\b/);
  return found ? found[1] : null;
}

function rowPosition(row) {
  const style = row.getAttribute("style") || "";
  const found = style.match(/translateY\(([\d.]+)px\)/);
  return found ? Number(found[1]) : null;
}

function currentChannelId() {
  const sidebar = kit.find('[data-qa="channel-sidebar"]');
  const selected = sidebar ? sidebar.getAttribute("data-qa-channel-sidebar-selected-item-id") || "" : "";
  if (/^[CDG][A-Z0-9]{8,}$/.test(selected)) return selected;
  const fromUrl = (location.pathname.split("/")[3] || "");
  return /^[CDG][A-Z0-9]{8,}$/.test(fromUrl) ? fromUrl : "";
}

// Find the sidebar row for a conversation id, scrolling the sidebar if the workspace is long.
async function findSidebarRow(id) {
  const scroller = await kit.waitFor(SIDEBAR_SCROLLER, 15000);
  const look = () => kit.findAll(SIDEBAR_ROW).find((row) => row.getAttribute("data-item-key") === id) || null;
  let row = look();
  let round = 0;
  while (!row && round < 30 && kit.timeLeft() > 8000) {
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
    if (atBottom && round > 4) break;
    scroller.scrollTop = atBottom ? 0 : Math.min(scroller.scrollHeight, scroller.scrollTop + Math.round(scroller.clientHeight * 0.8));
    await kit.sleep(450);
    row = look();
    round += 1;
  }
  return row;
}

function extractTs(itemRow) {
  const holder = itemRow.querySelector("[data-msg-ts]");
  const own = holder ? holder.getAttribute("data-msg-ts") || "" : "";
  if (/^\d{10}\.\d{6}$/.test(own)) return own;
  const key = itemRow.getAttribute("data-item-key") || "";
  if (/^\d{10}\.\d{6}$/.test(key)) return key;
  const span = itemRow.querySelector('[data-qa$="-message_text"]');
  const found = span ? (span.getAttribute("data-qa") || "").match(/(\d{10}\.\d{6})/) : null;
  return found ? found[1] : "";
}

function isoTime(ts) {
  const date = new Date(Number(ts.split(".")[0]) * 1000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

// The text as the page lays it out, with its line breaks.
function shownText(element) {
  return String(element.innerText || element.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function seeMoreButtons(itemRow) {
  return Array.from(itemRow.querySelectorAll('[data-qa="message_content"] button')).filter((button) =>
    button.getClientRects().length && (/^see more$/i.test(kit.text(button)) || button.getAttribute("data-qa") === "see_more"));
}

function repliesOf(itemRow) {
  const bar = itemRow.querySelector('[class*="reply_bar"], [data-qa*="reply_bar"]');
  const found = bar ? kit.text(bar).match(/(\d[\d,]*)\s+repl(?:y|ies)/i) : null;
  return found ? Number(found[1].replace(/,/g, "")) : 0;
}

function readMessage(itemRow) {
  const ts = extractTs(itemRow);
  const sender = itemRow.querySelector('[data-qa="message_sender_name"]');
  const timeShown = itemRow.querySelector("a.c-timestamp, [data-qa='timestamp_label']");
  const textElement = itemRow.querySelector('[data-qa="message-text"]') || itemRow.querySelector('[data-qa="message_content"]') || itemRow;
  const reactions = Array.from(itemRow.querySelectorAll('[class*="reaction_bar"] button, [class*="reaction_bar"] [role="button"]'))
    .map((reaction) => kit.text(reaction) || reaction.getAttribute("aria-label") || "")
    .filter(Boolean);
  const files = [];
  for (const file of itemRow.querySelectorAll('[data-qa="file_container"], [class*="file_container"], [class*="file_block"], [class*="file_preview"]')) {
    const name = kit.text(file.querySelector('[class*="title"], [class*="name"], a') || file);
    if (name && !files.includes(name)) files.push(name);
  }
  const permalink = itemRow.querySelector("a.c-timestamp[href]");
  return {
    ts,
    author: sender ? kit.text(sender) : "",
    authorCarried: false,
    time: isoTime(ts),
    timeShown: timeShown ? kit.text(timeShown) : "",
    text: shownText(textElement),
    textCut: seeMoreButtons(itemRow).length > 0,
    reactions,
    replies: repliesOf(itemRow),
    files,
    link: permalink ? new URL(permalink.getAttribute("href"), location.origin).href : "",
  };
}

// Slack removes messages from the page once they are off screen, so each one is read while it is there.
async function sweep(list, collected) {
  const rows = () => Array.from(list.querySelectorAll(".c-virtual_list__item")).filter((row) => row.querySelector('[data-qa="message_container"]'));
  let expanded = false;
  for (const row of rows()) {
    if (collected.has(extractTs(row))) continue;
    for (const button of seeMoreButtons(row)) { button.click(); expanded = true; }
  }
  if (expanded) await kit.sleep(350);
  for (const row of rows()) {
    const ts = extractTs(row);
    if (ts && (!collected.has(ts) || collected.get(ts).textCut)) collected.set(ts, readMessage(row));
  }
}

// Oldest first. Slack shows the author once for several messages in a row: carry it down.
function inOrder(collected) {
  const messages = Array.from(collected.values()).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  let author = "";
  for (const message of messages) {
    if (message.author && !message.authorCarried) author = message.author;
    else if (author) { message.author = author; message.authorCarried = true; }
  }
  return messages;
}

// The app takes a while to draw. Wait for its shell, then for the sidebar; the sidebar only
// exists in the channel view, so from the DMs, Activity or search views, go Home first.
const home = await kit.waitFor('[data-qa="tab_rail_home_button"]', 30000);
if (!kit.find(SIDEBAR)) {
  home.click();
  await kit.waitFor(SIDEBAR, 15000);
}

const wanted = parseChannelId(kit.inputs.channel);
if (!wanted) throw new Error("channel must be a conversation id or a link to one (as returned by list-channels)");

const row = await findSidebarRow(wanted);
if (!row) throw new Error("That conversation isn't in the sidebar: Slack only lists what you're a member of. Open it by hand first, or check the id.");

// Opening a channel marks it as read — this is the command's job, and it is disclosed.
const clickTarget = row.querySelector(".p-channel_sidebar__channel") || row.querySelector("a, button") || row;
clickTarget.click();

let opened = false;
for (let attempt = 0; attempt < 30 && !opened; attempt += 1) {
  await kit.sleep(300);
  opened = currentChannelId() === wanted;
}
if (!opened) throw new Error("Slack didn't open that conversation. It may be loading — run again.");

const pane = await kit.waitFor('[data-qa="message_pane"]', 15000);
const scroller = pane.querySelector(".c-virtual_list__scroll_container");
if (!scroller) throw new Error("The message list didn't appear for that conversation.");

// Wait for messages, or for Slack's own "beginning of history" banner that proves emptiness.
let sawForeword = false;
for (let attempt = 0; attempt < 40; attempt += 1) {
  if (scroller.querySelector('[data-qa="message_container"]')) break;
  if (kit.find(".p-message_pane__foreword, [data-qa*='foreword']")) { sawForeword = true; break; }
  await kit.sleep(400);
}

// Slack may open a conversation part-way up, at the first unread message: go to the newest one first.
const collected = new Map();
const atBottom = () => scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
let still = 0;
let lastHeight = -1;
for (let round = 0; round < 60 && still < 3 && kit.timeLeft() > 20000; round += 1) {
  still = atBottom() && scroller.scrollHeight === lastHeight ? still + 1 : 0;
  lastHeight = scroller.scrollHeight;
  scroller.scrollTop = scroller.scrollHeight;
  await kit.sleep(300);
}
const newestReached = still >= 3;
await sweep(scroller, collected);

const beginningShown = () => {
  const banner = kit.find(".p-message_pane__foreword, [data-qa*='foreword']");
  return Boolean(banner && banner.getClientRects().length && scroller.scrollTop <= 4);
};
// The oldest message asked for needs its author, which Slack may show only on an earlier one.
const enough = () => {
  const messages = inOrder(collected);
  return messages.length >= LIMIT && Boolean(messages[messages.length - LIMIT].author);
};
let reachedBeginning = sawForeword || beginningShown();
let quietRounds = 0;
while (!reachedBeginning && !enough() && quietRounds < 8 && kit.timeLeft() > 6000) {
  const before = collected.size;
  const top = scroller.scrollTop;
  scroller.scrollTop = Math.max(0, top - Math.round(scroller.clientHeight * 0.7));
  await kit.sleep(500);
  await sweep(scroller, collected);
  reachedBeginning = beginningShown();
  quietRounds = collected.size === before && scroller.scrollTop <= 4 ? quietRounds + 1 : 0;
}

const all = inOrder(collected);
const messages = all.slice(-LIMIT);
const olderLeft = all.length > messages.length || !reachedBeginning;

const notes = [];
if (!messages.length) {
  if (sawForeword || reachedBeginning) notes.push("Slack shows its 'beginning of history' banner: this conversation has no messages");
  else throw new Error("No messages appeared, and Slack didn't show its 'beginning of history' banner either — the conversation may still be loading. Run again.");
} else {
  if (olderLeft && messages.length >= LIMIT) notes.push("only the " + LIMIT + " latest messages are included; older ones exist or may exist");
  else if (olderLeft) notes.push("older messages may be missing: stopped before the beginning of the conversation");
  if (!newestReached) notes.push("the newest messages may be missing: Slack was still loading them");
}
const channelName = kit.find('[data-qa="channel_name"]');
const result = {
  channel: wanted,
  name: channelName ? kit.text(channelName) : "",
  count: messages.length,
  messages,
};
if (messages.some((message) => message.textCut)) {
  notes.push("some long messages were left shortened: their 'See more' wouldn't expand");
}
if (notes.length) result.note = notes.join("; ");

// A host refuses results over 64,000 characters: drop the oldest messages until it fits.
const noteBefore = result.note;
while (JSON.stringify(result).length > 63500 && result.messages.length > 1) {
  result.messages.shift();
  result.count = result.messages.length;
  result.note = (noteBefore ? noteBefore + "; " : "") + "cut to fit the 64,000-character limit: older messages were left out";
}
return result;
