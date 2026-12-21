// Reads one conversation: its subject and every message's sender, date, body text and attachments.
const MSG = 'div[role="main"] div[data-legacy-message-id], div[role="main"] div.adn';

function attachmentsOf(message) {
  const names = [];
  for (const element of message.querySelectorAll("span.aV3, [data-download-url]")) {
    const name = kit.text(element) || element.getAttribute("aria-label") || "";
    if (name) names.push(name);
  }
  return Array.from(new Set(names));
}

try {
  await kit.waitFor(MSG, 20000);
} catch (waitingError) {
  throw new Error(
    "The conversation didn't open: check the thread id (it comes from list-inbox or search-messages), " +
      "and that the conversation isn't in Spam or Trash."
  );
}

// Expand every message in the thread so the collapsed ones' bodies can be read too.
const expandAll = kit
  .findAll('div[role="main"] button[aria-label], div[role="main"] [role="button"][aria-label]')
  .find((button) => /^expand all$/i.test((button.getAttribute("aria-label") || "").trim()) && button.offsetParent);
if (expandAll) {
  expandAll.click();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const collapsed = kit
      .findAll('div[role="main"] button[aria-label]')
      .some((button) => /^collapse all$/i.test((button.getAttribute("aria-label") || "").trim()));
    if (collapsed) break;
    await kit.sleep(200);
  }
}

let messages = kit.findAll('div[role="main"] div[data-legacy-message-id]');
if (!messages.length) messages = kit.findAll('div[role="main"] div.adn');
if (!messages.length) {
  throw new Error("The conversation's messages didn't appear: are you signed in to Gmail in this window?");
}

const subjectHeading = kit.find('div[role="main"] h2');
const subject = subjectHeading ? kit.text(subjectHeading) : "";

const seen = new Set();
const out = [];
let truncated = false;
let missingBodies = 0;
for (const message of messages) {
  const senderSpan = message.querySelector("span[email]");
  const sender = senderSpan
    ? senderSpan.getAttribute("name") || (senderSpan.textContent || "").trim()
    : "";
  const email = senderSpan ? senderSpan.getAttribute("email") || "" : "";
  const dated = message.querySelector(".g3") || message.querySelector(".gk") || message.querySelector("span[title]");
  const date = dated ? kit.text(dated) : "";
  const bodyElement = message.querySelector(".a3s");
  let body = bodyElement ? kit.text(bodyElement) : "";
  if (!body) missingBodies += 1;
  if (body.length > 4000) {
    body = body.slice(0, 4000) + " …";
    truncated = true;
  }
  const key = (email || sender) + "|" + date + "|" + body.slice(0, 80);
  if (seen.has(key)) continue;
  seen.add(key);
  out.push({ sender, email, date, body, attachments: attachmentsOf(message) });
}

const result = { subject, count: out.length, messages: out };
const notes = [];
if (truncated) notes.push("long messages were cut to their first 4,000 characters");
if (missingBodies) {
  notes.push(missingBodies + " message(s) had no readable text: they may still be loading or trimmed by Gmail");
}
if (notes.length) result.note = notes.join("; ");
return result;
