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
  const key = itemRow.getAttribute("data-item-key") || "";
  if (/^\d{10}\.\d{6}$/.test(key)) return key;
  const span = itemRow.querySelector('[data-qa$="-message_text"]');
  const fromSpan = span ? (span.getAttribute("data-qa") || "").match(/(\d{10}\.\d{6})/) : null;
  if (fromSpan) return fromSpan[1];
  return "";
}

function isoTime(ts) {
  const date = new Date(Number(ts.split(".")[0]) * 1000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function readMessage(itemRow) {
  const ts = extractTs(itemRow);
  const sender = itemRow.querySelector('[data-qa="message_sender_name"]');
  const timeShown = itemRow.querySelector("a.c-timestamp, [data-qa='timestamp_label']");
  const textSpan = itemRow.querySelector('[data-qa="message-text"]') || itemRow.querySelector('[data-qa$="-message_text"]');
  const seeMoreButtons = () => Array.from(itemRow.querySelectorAll("button")).filter((button) => {
    if (!button.offsetParent && !button.getClientRects().length) return false;
    return /^see more/i.test(kit.text(button)) || (button.getAttribute("data-qa") || "") === "see_more";
  });
  for (const button of seeMoreButtons()) button.click();
  const reactions = Array.from(itemRow.querySelectorAll('[class*="reaction_bar"] button, [class*="reaction_bar"] [role="button"]'))
    .map((reaction) => kit.text(reaction))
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
    time: isoTime(ts),
    timeShown: timeShown ? kit.text(timeShown) : "",
    text: textSpan ? kit.text(textSpan) : kit.text(itemRow),
    textCut: seeMoreButtons().length > 0,
    reactions,
    files,
    link: permalink ? new URL(permalink.getAttribute("href"), location.origin).href : "",
  };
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

// Find the message that starts the thread, scrolling up through history if it isn't on screen.
function findMessageRow() {
  return Array.from(scroller.querySelectorAll(".c-virtual_list__item")).find((itemRow) => extractTs(itemRow) === ts) || null;
}
let messageRow = findMessageRow();
let rounds = 0;
while (!messageRow && rounds < 25 && kit.timeLeft() > 10000) {
  const foreword = kit.find(".p-message_pane__foreword, [data-qa*='foreword']");
  const atTop = scroller.scrollTop <= 0;
  if (atTop && (rounds > 2 || foreword)) break;
  scroller.scrollTop = Math.max(0, scroller.scrollTop - Math.round(scroller.clientHeight * 0.9));
  await kit.sleep(700);
  messageRow = findMessageRow();
  rounds += 1;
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
startThread.click();

const flexpane = await kit.waitFor(".p-flexpane .c-virtual_list__item", 15000);
await kit.sleep(1200); // let the thread settle

// The thread panel's own count, when it shows one ("N replies").
let replyCount = null;
const subtitle = kit.find(".p-flexpane [data-qa='subtitle']");
if (subtitle) {
  const digits = (kit.text(subtitle).match(/(\d[\d,]*)/) || [])[1];
  if (digits) replyCount = Number(digits.replace(/,/g, ""));
}

// First message and every reply, in time order.
const threadScroller = kit.find(".p-flexpane .c-virtual_list__scroll_container");
if (!threadScroller) throw new Error("The thread panel opened but its message list didn't appear.");
const collected = new Map();
function sweep() {
  for (const itemRow of threadScroller.querySelectorAll(".c-virtual_list__item")) {
    if (!itemRow.querySelector('[data-qa="message_container"]')) continue; // the reply box, banners
    const rowTs = extractTs(itemRow);
    if (!rowTs) continue;
    if (!collected.has(rowTs)) collected.set(rowTs, itemRow);
  }
}
sweep();
let quietRounds = 0;
while (quietRounds < 3 && kit.timeLeft() > 5000) {
  const before = collected.size;
  const atBottom = threadScroller.scrollTop + threadScroller.clientHeight >= threadScroller.scrollHeight - 4;
  if (atBottom) quietRounds += 1; else quietRounds = 0;
  threadScroller.scrollTop = Math.min(threadScroller.scrollHeight, threadScroller.scrollTop + Math.round(threadScroller.clientHeight * 0.8));
  await kit.sleep(600);
  sweep();
  if (collected.size === before && atBottom && quietRounds >= 3) break;
}

const ordered = Array.from(collected.entries()).sort((a, b) => Number(a[0].split(".")[0]) - Number(b[0].split(".")[0]));
const messages = ordered.map(([rowTs, itemRow]) => {
  const message = readMessage(itemRow);
  message.authorCarried = false;
  return message;
});
if (!messages.length) throw new Error("The thread panel opened but no messages appeared in it. Run again.");

const firstMessage = messages.find((message) => message.ts === ts) || messages[0];
const replies = messages.filter((message) => message !== firstMessage);
if (replyCount === null) replyCount = replies.length;

const notes = [];
if (messages.length - 1 < replyCount) notes.push("some replies may be missing: the panel says " + replyCount + " replies, " + replies.length + " were read");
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
let serialized = JSON.stringify(result);
while (serialized.length > 63500 && result.replies.length > 0) {
  result.replies.pop();
  result.count = 1 + result.replies.length;
  result.note = (result.note ? result.note + "; " : "") + "cut to fit the 64,000-character limit; the latest replies were left out";
  serialized = JSON.stringify(result);
}
return result;
