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
  const key = itemRow.getAttribute("data-item-key") || "";
  if (/^\d{10}\.\d{6}$/.test(key)) return key;
  const span = itemRow.querySelector('[data-qa$="-message_text"]');
  const fromSpan = span ? (span.getAttribute("data-qa") || "").match(/(\d{10}\.\d{6})/) : null;
  if (fromSpan) return fromSpan[1];
  const stamp = itemRow.querySelector("a.c-timestamp[href*='/p']");
  const fromStamp = stamp ? (stamp.getAttribute("href") || "").match(/p(\d{16})\b/) : null;
  if (fromStamp) return fromStamp[1].slice(0, 10) + "." + fromStamp[1].slice(10);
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

  // "See more" shortens long messages: expand it, or say the text was cut.
  const seeMoreButtons = () => Array.from(itemRow.querySelectorAll("button")).filter((button) => {
    if (!button.offsetParent && !button.getClientRects().length) return false;
    return /^see more/i.test(kit.text(button)) || (button.getAttribute("data-qa") || "") === "see_more";
  });
  for (const button of seeMoreButtons()) button.click();
  let textCut = seeMoreButtons().length > 0; // still offering more after expanding: text stays cut

  const reactions = Array.from(itemRow.querySelectorAll('[class*="reaction_bar"] button, [class*="reaction_bar"] [role="button"]'))
    .map((reaction) => kit.text(reaction))
    .filter(Boolean);

  let replies = 0;
  const replyBar = itemRow.querySelector('[class*="reply_bar"], [data-qa*="reply_bar"], [class*="thread_indicator"], [data-qa*="thread_reply"]');
  if (replyBar) {
    const digits = (kit.text(replyBar).match(/(\d[\d,]*)/) || [])[1];
    if (digits) replies = Number(digits.replace(/,/g, ""));
  }

  const files = [];
  for (const file of itemRow.querySelectorAll('[data-qa="file_container"], [class*="file_container"], [class*="file_block"], [class*="file_preview"]')) {
    const name = kit.text(file.querySelector('[class*="title"], [class*="name"], a') || file);
    if (name && !files.includes(name)) files.push(name);
  }

  const permalink = itemRow.querySelector("a.c-timestamp[href]");
  return {
    ts,
    author: sender ? kit.text(sender) : "",
    authorVisible: Boolean(sender && (sender.offsetParent || sender.getClientRects().length)),
    time: isoTime(ts),
    timeShown: timeShown ? kit.text(timeShown) : "",
    text: textSpan ? kit.text(textSpan) : kit.text(itemRow),
    textCut,
    reactions,
    replies,
    files,
    link: permalink ? new URL(permalink.getAttribute("href"), location.origin).href : (ts ? new URL("/client/" + location.pathname.split("/")[2] + "/" + currentChannelId() + "/" + ts.replace(".", ""), location.origin).href : ""),
  };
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

// Collect messages by their timestamp while scrolling up through the history.
const collected = new Map();
function sweep() {
  for (const itemRow of scroller.querySelectorAll(".c-virtual_list__item")) {
    if (!itemRow.querySelector('[data-qa="message_container"]')) continue; // day dividers, banners, the composer
    const ts = extractTs(itemRow);
    if (!ts) continue;
    if (!collected.has(ts)) collected.set(ts, itemRow);
  }
}
sweep();
let quietRounds = 0;
let reachedBeginning = sawForeword;
while (!reachedBeginning && collected.size < LIMIT && quietRounds < 3 && kit.timeLeft() > 5000) {
  const before = collected.size;
  const foreword = kit.find(".p-message_pane__foreword, [data-qa*='foreword']");
  if (foreword && (foreword.offsetParent || foreword.getClientRects().length) && scroller.scrollTop <= 0) {
    reachedBeginning = true;
    sweep();
    break;
  }
  scroller.scrollTop = Math.max(0, scroller.scrollTop - Math.round(scroller.clientHeight * 0.9));
  await kit.sleep(700);
  sweep();
  quietRounds = collected.size === before && scroller.scrollTop <= 0 ? quietRounds + 1 : 0;
}

// Time order, oldest first; carry the author over when Slack hides it for grouped messages.
const ordered = Array.from(collected.entries()).sort((a, b) => Number(a[0].split(".")[0]) - Number(b[0].split(".")[0]));
const messages = [];
let lastAuthor = "";
for (const [ts, itemRow] of ordered) {
  const message = readMessage(itemRow);
  if (message.author) {
    lastAuthor = message.author;
    message.authorCarried = false;
  } else {
    // Slack hides the author on later messages by the same person; the DOM shows it's the same
    // grouping (no sender row at all), so the author is the message above's.
    message.author = lastAuthor;
    message.authorCarried = Boolean(lastAuthor);
  }
  messages.push(message);
}

const notes = [];
if (!messages.length) {
  if (sawForeword || reachedBeginning) notes.push("Slack shows its 'beginning of history' banner: this conversation has no messages");
  else throw new Error("No messages appeared, and Slack didn't show its 'beginning of history' banner either — the conversation may still be loading. Run again.");
} else {
  if (!reachedBeginning) notes.push("older messages may be missing: stopped before the beginning of history");
  if (messages.length >= LIMIT) notes.push("only the " + LIMIT + " latest messages were read (raise the limit for more)");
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
let serialized = JSON.stringify(result);
while (serialized.length > 63500 && result.messages.length > 1) {
  result.messages.shift();
  result.count = result.messages.length;
  result.note = (result.note ? result.note + "; " : "") + "cut to fit the 64,000-character limit; older messages were left out";
  serialized = JSON.stringify(result);
}
return result;
