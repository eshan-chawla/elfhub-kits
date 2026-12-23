// Reads one Slack thread — the first message and every reply — from a message's link.
// Opening the channel and its thread MARKS THEM AS READ; that is what this command does, by
// design. It never types in the reply box, reacts or sends.
const SIDEBAR = ".p-channel_sidebar";
const SIDEBAR_SCROLLER = ".p-channel_sidebar .c-virtual_list__scroll_container";
const SIDEBAR_ROW = ".p-channel_sidebar .c-virtual_list__item";

function parseThreadLink(value) {
  const raw = String(value || "").trim();
  const channelMatch = raw.match(/\b([CDG][A-Z0-9]{8,})\b/);
  let ts = null;
  const withDot = raw.match(/(\d{10}\.\d{6})/);
  if (withDot) ts = withDot[1];
  else {
    const withoutDot = raw.match(/p(\d{16})\b/);
    if (withoutDot) ts = withoutDot[1].slice(0, 10) + "." + withoutDot[1].slice(10);
  }
  return { channel: channelMatch ? channelMatch[1] : null, ts };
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
  const fromUrl = location.pathname.split("/")[3] || "";
  return /^[CDG][A-Z0-9]{8,}$/.test(fromUrl) ? fromUrl : "";
}

async function findSidebarRow(id) {
  const scroller = await kit.waitFor(SIDEBAR_SCROLLER, 15000);
  const look = () => kit.findAll(SIDEBAR_ROW).find((row) => row.getAttribute("data-item-key") === id) || null;
  let row = look();
  let round = 0;
  while (!row && round < 30 && kit.timeLeft() > 10000) {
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

const { channel, ts } = parseThreadLink(kit.inputs.thread);
if (!channel || !ts) {
  throw new Error("thread must be a message's link (as read-channel returns), with a conversation id and a message timestamp in it");
}

if (currentChannelId() !== channel) {
  const row = await findSidebarRow(channel);
  if (!row) throw new Error("The conversation this thread lives in isn't in the sidebar. Open it by hand first, or check the link.");
  const clickTarget = row.querySelector(".p-channel_sidebar__channel") || row.querySelector("a, button") || row;
  clickTarget.click();
  let opened = false;
  for (let attempt = 0; attempt < 30 && !opened; attempt += 1) {
    await kit.sleep(300);
    opened = currentChannelId() === channel;
  }
  if (!opened) throw new Error("Slack didn't open the conversation this thread lives in. It may be loading — run again.");
}

const pane = await kit.waitFor('[data-qa="message_pane"]', 15000);
const scroller = pane.querySelector(".c-virtual_list__scroll_container");
if (!scroller) throw new Error("The message list didn't appear for that conversation.");

// Find the message that starts the thread. The times of the messages on screen say which way to scroll, and
// Slack loads more at either end after a moment.
const rowsWithTime = () => Array.from(scroller.querySelectorAll(".c-virtual_list__item")).filter((row) => extractTs(row));
let messageRow = null;
let waited = 0;
let lastSeen = "";
while (kit.timeLeft() > 25000 && waited < 10) {
  const rows = rowsWithTime();
  messageRow = rows.find((row) => extractTs(row) === ts) || null;
  if (messageRow) break;
  const times = rows.map(extractTs).sort();
  if (times.length && times[0] < ts && ts < times[times.length - 1]) break; // its place is on screen, and it isn't there
  const seen = times[0] + times[times.length - 1];
  waited = seen === lastSeen ? waited + 1 : 0;
  lastSeen = seen;
  const step = Math.round(scroller.clientHeight * 0.7);
  if (times.length) scroller.scrollTop += times[times.length - 1] < ts ? step : -step;
  await kit.sleep(450);
}
if (!messageRow) {
  throw new Error("That message wasn't found in the channel: it may be older than what Slack loads, or the link is wrong.");
}

// Open the thread panel with Slack's own "Reply in thread" action (the hover toolbar).
const content = messageRow.querySelector('[data-qa="message_content"]');
if (!content) throw new Error("That message didn't render its contents; run read-channel on the conversation and try again.");
for (const type of ["pointerover", "mouseover", "mousemove"]) {
  content.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
}
await kit.sleep(700);
const startThread = messageRow.querySelector('[data-qa="start_thread"]');
if (!startThread) throw new Error("Slack's 'Reply in thread' action didn't appear for that message. Run again with the channel open.");
const repliesInChannel = repliesOf(messageRow);
startThread.click();

// Another thread may already be open in the panel: wait until it shows this one's first message.
const panelList = () => kit.find(".p-flexpane .c-virtual_list__scroll_container");
const holdsThread = () => {
  const list = panelList();
  return Boolean(list) && Array.from(list.querySelectorAll(".c-virtual_list__item")).some((row) => extractTs(row) === ts);
};
await kit.waitFor(".p-flexpane .c-virtual_list__item", 15000);
for (let attempt = 0; attempt < 30 && !holdsThread(); attempt += 1) {
  if (panelList()) panelList().scrollTop = 0;
  await kit.sleep(400);
}
if (!holdsThread()) throw new Error("The thread panel didn't show that message. Run again.");
await kit.sleep(800); // let the replies draw

// How many replies Slack says there are: in the panel, or under the message in the channel.
const panel = kit.find(".p-flexpane");
const said = panel ? kit.text(panel).match(/(?:^|\D)(\d[\d,]*)\s+repl(?:y|ies)\b/i) : null;
let replyCount = repliesInChannel || (said && kit.find(".p-flexpane [data-qa='subtitle']")
  && /repl(?:y|ies)/i.test(kit.text(kit.find(".p-flexpane [data-qa='subtitle']"))) ? Number(said[1].replace(/,/g, "")) : null);

// From the first message down to the last reply.
const threadScroller = panelList();
threadScroller.scrollTop = 0;
await kit.sleep(400);
const collected = new Map();
await sweep(threadScroller, collected);
let quietRounds = 0;
let reachedEnd = false;
while (kit.timeLeft() > 5000) {
  const before = collected.size;
  const height = threadScroller.scrollHeight;
  threadScroller.scrollTop = Math.min(height, threadScroller.scrollTop + Math.round(threadScroller.clientHeight * 0.7));
  await kit.sleep(400);
  await sweep(threadScroller, collected);
  const atBottom = threadScroller.scrollTop + threadScroller.clientHeight >= threadScroller.scrollHeight - 4;
  quietRounds = atBottom && collected.size === before && threadScroller.scrollHeight === height ? quietRounds + 1 : 0;
  if (quietRounds >= 4) { reachedEnd = true; break; }
}

const messages = inOrder(collected);
const firstMessage = messages.find((message) => message.ts === ts);
if (!firstMessage) throw new Error("The thread panel opened but its first message didn't appear. Run again.");
const replies = messages.filter((message) => message !== firstMessage);
if (replyCount === null) replyCount = replies.length;

const notes = [];
if (replies.length < replyCount) notes.push("some replies may be missing: Slack says " + replyCount + ", and " + replies.length + " were read");
else if (!reachedEnd) notes.push("some replies may be missing: stopped before the end of the thread");
if (messages.some((message) => message.textCut)) notes.push("some long messages were left shortened: their 'See more' wouldn't expand");

// Put the panel away again, so the channel is left as it was found.
const close = kit.find('.p-flexpane [data-qa="close_flexpane"]');
if (close) close.click();

const result = {
  channel,
  replyCount,
  count: messages.length,
  firstMessage,
  replies,
};
if (notes.length) result.note = notes.join("; ");

// A host refuses results over 64,000 characters: drop the latest replies until it fits.
const noteBefore = result.note;
while (JSON.stringify(result).length > 63500 && result.replies.length > 0) {
  result.replies.pop();
  result.count = 1 + result.replies.length;
  result.note = (noteBefore ? noteBefore + "; " : "") + "cut to fit the 64,000-character limit: the latest replies were left out";
}
return result;
