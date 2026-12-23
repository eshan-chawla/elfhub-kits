// Posts one comment on an issue or pull request, clicking Comment once and checking it appeared.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const number = Number(kit.inputs.number);
const text = String(kit.inputs.body ?? "");
if (!owner || !repo || !Number.isInteger(number) || number < 1) {
  throw new Error("Give the repository owner, repository name and issue or pull request number.");
}
if (!text.trim()) throw new Error("Write the comment text in body.");

function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}
function setFieldValue(field, value) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
function findCommentBox() {
  const boxes = Array.from(kit.findAll("textarea")).filter(visible);
  return boxes.find((field) =>
    /leave a comment|format your comment|add a comment/i.test((field.placeholder || "") + " " + (field.getAttribute("aria-label") || ""))
  ) || boxes.find((field) => /Markdown value/i.test(field.getAttribute("aria-label") || "")) || boxes[0] || null;
}
function findCommentButton(box) {
  const buttons = Array.from(kit.findAll("button")).filter((button) =>
    visible(button) && kit.text(button).replace(/\s+/g, " ").trim() === "Comment"
  );
  if (!buttons.length) return null;
  let ancestor = box ? box.parentElement : null;
  while (ancestor) {
    const nearby = buttons.find((button) => ancestor.contains(button));
    if (nearby) return nearby;
    ancestor = ancestor.parentElement;
  }
  return buttons[0];
}
function enabled(button) {
  return Boolean(button && !button.disabled && button.getAttribute("aria-disabled") !== "true");
}

let box = null;
const boxDeadline = Date.now() + 20000;
while (Date.now() < boxDeadline) {
  box = findCommentBox();
  if (box && visible(box)) break;
  await kit.sleep(200);
}
if (!box) {
  throw new Error("The comment box didn't appear: check the issue or pull request exists and comments are open.");
}
let button = findCommentButton(box);
if (!button) throw new Error("The Comment button wasn't found next to the comment box.");

box.focus();
setFieldValue(box, text);
if (box.value !== text) throw new Error("The comment text didn't stay in the comment box.");
const enabledDeadline = Date.now() + 5000;
while (Date.now() < enabledDeadline && !enabled(findCommentButton(box))) await kit.sleep(150);
button = findCommentButton(box);
if (!enabled(button)) {
  throw new Error("The Comment button didn't become available after filling the comment.");
}

const beforeHeaders = kit.findAll('[data-testid="comment-header"]').length;
const words = text.replace(/[`*_#>\[\]()!-]/g, " ").match(/[A-Za-z0-9]{3,}/g) || [];
const keyword = words.sort((a, b) => b.length - a.length)[0] || "";
button.click();

let confirmed = false;
const deadline = Date.now() + 25000;
while (Date.now() < deadline && kit.timeLeft() > 1000) {
  const headers = kit.findAll('[data-testid="comment-header"]');
  if (headers.length > beforeHeaders) {
    const pageText = (kit.find("main") ? kit.find("main").innerText || "" : "").toLowerCase();
    if (!keyword || pageText.includes(keyword.toLowerCase())) {
      confirmed = true;
      break;
    }
  }
  await kit.sleep(250);
}
if (confirmed) {
  return { posted: true, link: location.href.split("#")[0] };
}
return {
  posted: false,
  note: "Comment was clicked, but the new comment didn't appear on the page. Check the issue before trying again.",
};
