const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 100;
const ITEM = "ytd-channel-renderer";
const EMPTY = /no subscriptions|don.t have any subscriptions|subscriptions will appear|you haven.t subscribed|subscribe to channels/i;

const waitDeadline = Date.now() + 15000;
let items = [];
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  items = kit.findAll(ITEM);
  if (items.length > 0) break;
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (EMPTY.test(body) || /sign in/i.test(body)) break;
  await kit.sleep(250);
}
if (items.length === 0) {
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (EMPTY.test(body)) {
    return { count: 0, channels: [], note: "You aren't subscribed to any channels." };
  }
  if (/sign in/i.test(body) || !body) {
    throw new Error("Sign in to YouTube to see your subscriptions.");
  }
  throw new Error("YouTube didn't show any subscriptions.");
}

const list = await kit.loadAll(ITEM, { maxItems: limit, quietMilliseconds: 1200 });
const seen = new Set();
const channels = [];
for (const card of list.items) {
  const name = kit.text(card.querySelector("#channel-title #text, #channel-name #text, ytd-channel-name #text, #text"));
  const linkEl = card.querySelector("#main-link[href], a.channel-link[href]");
  const href = linkEl ? linkEl.getAttribute("href") || "" : "";
  if (!name || !href) continue;
  let url;
  try {
    url = new URL(href, location.origin);
  } catch (error) {
    continue;
  }
  const link = url.href;
  if (seen.has(link)) continue;
  seen.add(link);
  const handleText = kit.text(card.querySelector("#subscribers"));
  let handle = "";
  if (/^@/.test(handleText)) handle = handleText;
  else if (/^\/@/.test(url.pathname)) handle = url.pathname.split("/")[1] || "";
  const subscribers = kit.text(card.querySelector("#video-count"));
  channels.push({ name, handle, subscribers, link });
  if (channels.length >= limit) break;
}

if (channels.length === 0) throw new Error("No subscriptions could be read from this page.");
const result = { count: channels.length, channels };
const notes = ["YouTube doesn't show a subscription total on this page."];
if (channels.length >= limit) notes.push(`Stopped at limit ${limit}; more subscriptions may exist.`);
if (!list.complete && list.reason && list.reason !== "reached maxItems" && channels.length < limit) {
  notes.push(`The list may be incomplete (${list.reason}).`);
}
result.note = notes.join(" ");
return result;
