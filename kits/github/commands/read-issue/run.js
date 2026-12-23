// Reads one issue, expanding the timeline's Load more control to reach collapsed comments.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const number = Number(kit.inputs.number);
if (!owner || !repo || !Number.isInteger(number) || number < 1) {
  throw new Error("Give the repository owner, repository name and issue number.");
}

function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

function blockText(element) {
  if (!element) return "";
  // innerText leaves out closed "details" sections: open them for the read, then close them again.
  const closed = Array.from(element.querySelectorAll("details:not([open])"));
  for (const section of closed) section.open = true;
  const text = (element.innerText || element.textContent || "").replace(/\r\n/g, "\n").trim();
  for (const section of closed) section.open = false;
  return text;
}

function clip(text, maximum) {
  if (text.length <= maximum) return { text, cut: false };
  return { text: text.slice(0, maximum), cut: true };
}

let titleElement = null;
const titleDeadline = Date.now() + 20000;
while (Date.now() < titleDeadline) {
  if (/\/pull\//.test(location.pathname)) {
    throw new Error("This number is a pull request, not an issue: use read-pull-request.");
  }
  titleElement = kit.find('[data-testid="issue-title"]');
  if (titleElement) break;
  await kit.sleep(150);
}
if (!titleElement) {
  if (/\/pull\//.test(location.pathname)) {
    throw new Error("This number is a pull request, not an issue: use read-pull-request.");
  }
  throw new Error("The issue page didn't load: check the repository, issue number and that you can view it.");
}
const bodyElement = await kit.waitFor('[data-testid="issue-body"]', 15000).catch(() => null);
if (!bodyElement) throw new Error("The issue's body didn't load.");
const readyDeadline = Date.now() + 15000;
while (Date.now() < readyDeadline) {
  const app = kit.find("react-app");
  const appLoaded = !app || app.classList.contains("loaded");
  if (document.readyState === "complete" && appLoaded
    && kit.findAll('[data-testid*="skeleton"]').length === 0) break;
  await kit.sleep(150);
}
const timelineDeadline = Date.now() + 15000;
while (Date.now() < timelineDeadline) {
  if (kit.find('[data-testid="issue-timeline-container"]')
    || kit.findAll('[data-testid^="comment-viewer-outer-box-"]').length > 0) break;
  await kit.sleep(200);
}
if (!kit.find('[data-testid="issue-timeline-container"]')
  && kit.findAll('[data-testid^="comment-viewer-outer-box-"]').length === 0) {
  throw new Error("The issue's comment timeline didn't load: check that the issue is visible and comments are open.");
}

function timelineSnapshot() {
  const buttons = Array.from(kit.findAll('button[data-testid^="issue-timeline-load-more"]')).filter(visible);
  const container = buttons[0]
    ? buttons[0].closest('[data-testid*="load-more-container"]') || buttons[0].parentElement
    : null;
  return [
    kit.findAll('[data-testid^="comment-viewer-outer-box-"]').length,
    buttons.length,
    container ? kit.text(container) : "",
    kit.text(kit.find('[data-testid="issue-timeline-container"]')).length,
  ].join("|");
}
let lastSnapshot = timelineSnapshot();
let quietSince = Date.now();
const settleDeadline = Date.now() + 8000;
while (Date.now() < settleDeadline && kit.timeLeft() > 4000) {
  await kit.sleep(200);
  const snapshot = timelineSnapshot();
  if (snapshot !== lastSnapshot) {
    lastSnapshot = snapshot;
    quietSince = Date.now();
  } else if (Date.now() - quietSince >= 1500) {
    break;
  }
}

let collapsed = false;
let loadMoreClicks = 0;
while (loadMoreClicks < 12 && kit.timeLeft() > 6000) {
  const button = Array.from(kit.findAll('button[data-testid^="issue-timeline-load-more"]')).find(visible);
  if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") break;
  const beforeCount = kit.findAll('[data-testid^="comment-viewer-outer-box-"]').length;
  const container = button.closest('[data-testid*="load-more-container"]') || button.parentElement;
  const beforeText = container ? kit.text(container) : "";
  button.scrollIntoView({ block: "center" });
  button.click();
  loadMoreClicks += 1;

  let progressed = false;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && kit.timeLeft() > 1000) {
    const nowButton = Array.from(kit.findAll('button[data-testid^="issue-timeline-load-more"]')).find(visible);
    const nowCount = kit.findAll('[data-testid^="comment-viewer-outer-box-"]').length;
    const nowContainer = nowButton
      ? nowButton.closest('[data-testid*="load-more-container"]') || nowButton.parentElement
      : null;
    const nowText = nowContainer ? kit.text(nowContainer) : "";
    if (!nowButton || nowCount > beforeCount || nowText !== beforeText) {
      progressed = true;
      break;
    }
    await kit.sleep(200);
  }
  if (!progressed) {
    collapsed = true;
    break;
  }
  const finishDeadline = Date.now() + 15000;
  while (Date.now() < finishDeadline && kit.timeLeft() > 1000) {
    const nowButton = Array.from(kit.findAll('button[data-testid^="issue-timeline-load-more"]')).find(visible);
    if (!nowButton) break;
    const busy = nowButton.getAttribute("data-loading") === "true" || nowButton.disabled
      || nowButton.getAttribute("aria-disabled") === "true";
    if (!busy) break;
    await kit.sleep(150);
  }
}
if (Array.from(kit.findAll('button[data-testid^="issue-timeline-load-more"]')).some(visible)) collapsed = true;

const title = kit.text(titleElement);
const stateElement = kit.find('[data-testid="header-state"]');
let state = "";
if (stateElement) {
  const status = (stateElement.getAttribute("data-status") || "").toLowerCase();
  const label = kit.text(stateElement).toLowerCase();
  if (/closed|done|skip/.test(status) || /\bclosed\b/.test(label)) state = "closed";
  else if (/open/.test(status) || /\bopen\b/.test(label)) state = "open";
  else state = status || label;
}

const author = kit.text(kit.find('[data-testid="issue-body-header-author"]'));
const bodyRaw = blockText(
  bodyElement.querySelector('[data-testid="markdown-body"]') || bodyElement.querySelector(".markdown-body")
);
const bodyClipped = clip(bodyRaw, 20000);
let noteParts = [];
if (bodyClipped.cut) noteParts.push("The issue body was cut at 20,000 characters.");

function listTexts(selectors) {
  const values = [];
  for (const selector of selectors) {
    for (const element of kit.findAll(selector)) {
      const value = kit.text(element);
      if (value && !values.includes(value)) values.push(value);
    }
    if (values.length) break;
  }
  return values;
}
const labels = listTexts(['[data-testid="issue-labels"] a', '[data-testid="sidebar-labels-section"] a']);
const assignees = listTexts(['[data-testid="sidebar-assignees-section"] a', '[data-testid="issue-assignees"] a']);

const boxes = kit.findAll('[data-testid^="comment-viewer-outer-box-"]');
const comments = [];
let anyCommentCut = false;
let omittedComments = 0;
let currentSize = JSON.stringify({
  number, title, state, author, body: bodyClipped.text, labels, assignees,
}).length;
for (let index = 0; index < boxes.length; index += 1) {
  const box = boxes[index];
  const header = box.querySelector('[data-testid="comment-header"]');
  const authorElement = header
    ? header.querySelector('a[data-testid="avatar-link"]') || header.querySelector("a[href]")
    : null;
  const timeElement = header ? header.querySelector("relative-time") : null;
  const commentBodyRaw = blockText(
    box.querySelector('[data-testid="markdown-body"]') || box.querySelector(".markdown-body")
  );
  const clipped = clip(commentBodyRaw, 4000);
  if (clipped.cut) anyCommentCut = true;
  const comment = {
    author: kit.text(authorElement),
    date: timeElement
      ? (timeElement.getAttribute("title") || timeElement.getAttribute("datetime") || kit.text(timeElement))
      : "",
    body: clipped.text,
  };
  const size = JSON.stringify(comment).length + 2;
  if (currentSize + size > 52000) {
    omittedComments = boxes.length - comments.length;
    break;
  }
  currentSize += size;
  comments.push(comment);
}
if (anyCommentCut) noteParts.push("Long comment bodies were cut at 4,000 characters.");
if (omittedComments > 0) {
  noteParts.push("The result was cut to fit: " + omittedComments + " later comment(s) were left out.");
}
if (collapsed) {
  noteParts.push("Some comments are collapsed behind GitHub's Load more control and couldn't be loaded.");
}

const result = {
  number,
  title,
  state,
  author,
  body: bodyClipped.text,
  labels,
  assignees,
  commentCount: comments.length,
  comments,
};
if (noteParts.length) result.note = noteParts.join(" ");
return result;
