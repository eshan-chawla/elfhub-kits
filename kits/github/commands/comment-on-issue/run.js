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
// The form is drawn before GitHub's own code takes it over and clears it: anything filled earlier is lost.
function pageReady() {
  const app = kit.find("react-app");
  return document.readyState === "complete" && (!app || app.classList.contains("loaded"));
}
// GitHub also swaps a field for a new one just after loading: wait until the same one has stayed for a while.
async function settledField(find, milliseconds) {
  const deadline = Date.now() + milliseconds;
  let field = null;
  let since = Date.now();
  while (Date.now() < deadline) {
    const current = pageReady() ? find() : null;
    if (current !== field) {
      field = current;
      since = Date.now();
    } else if (field && Date.now() - since >= 1200) {
      return field;
    }
    await kit.sleep(100);
  }
  return null;
}
// Fills a field and checks the text is still there a moment later, looking the field up again each time.
async function fillAndKeep(find, value) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const field = find();
    if (field) {
      field.focus();
      setFieldValue(field, value);
      await kit.sleep(700);
      const current = find();
      if (current && current.value === value) return true;
    }
    await kit.sleep(300);
  }
  return false;
}

let box = await settledField(findCommentBox, 25000);
if (!box) {
  throw new Error("The comment box didn't appear: check the issue or pull request exists and comments are open.");
}
let button = findCommentButton(box);
if (!button) throw new Error("The Comment button wasn't found next to the comment box.");

// GitHub brings back a comment the user started and didn't send: never overwrite it.
if (box.value.trim() && box.value !== text) {
  throw new Error("The comment box already holds an unsent draft. Nothing was sent: the user should post or clear that draft first, then run this again.");
}
if (!(await fillAndKeep(findCommentBox, text))) throw new Error("The comment text didn't stay in the comment box.");
box = findCommentBox();
const enabledDeadline = Date.now() + 5000;
while (Date.now() < enabledDeadline && !enabled(findCommentButton(box))) await kit.sleep(150);
button = findCommentButton(box);
if (!enabled(button)) {
  throw new Error("The Comment button didn't become available after filling the comment.");
}

box = findCommentBox();
button = findCommentButton(box);
if (!box || box.value !== text || !enabled(button)) {
  throw new Error("The page cleared the comment before it could be posted. Nothing was sent: run it again.");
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
