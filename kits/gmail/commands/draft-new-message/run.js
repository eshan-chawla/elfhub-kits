// Opens a new compose window and fills To, Cc, Subject and the body. Nothing is sent.
const COMPOSE_TO = 'div[role="dialog"] textarea[name="to"]';

function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

function setFieldValue(field, value) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

function typeInto(element, text, beforeWhatIsThere) {
  element.focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(Boolean(beforeWhatIsThere));
  selection.addRange(range);
  document.execCommand("insertText", false, beforeWhatIsThere ? text + "\n\n" : text);
  element.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

try {
  await kit.waitFor(COMPOSE_TO, 20000);
} catch (waitingError) {
  throw new Error("The compose window didn't open: are you signed in to Gmail in this window?");
}

let dialog = null;
for (const candidate of kit.findAll('div[role="dialog"]')) {
  if (candidate.querySelector('textarea[name="to"]') && visible(candidate)) dialog = candidate;
}
if (!dialog) throw new Error("The compose window didn't open properly.");

const filled = [];
const leftForTheUser = [];

const toField = dialog.querySelector('textarea[name="to"]');
if (kit.inputs.to) {
  toField.focus();
  setFieldValue(toField, kit.inputs.to);
  if ((toField.value || "").includes(kit.inputs.to)) filled.push("to");
  else leftForTheUser.push("to");
} else {
  leftForTheUser.push("to");
}

if (kit.inputs.cc) {
  let ccField = dialog.querySelector('textarea[name="cc"]');
  if (!ccField || !visible(ccField)) {
    const ccToggle = Array.from(dialog.querySelectorAll('[role="button"], [role="link"]')).find(
      (element) =>
        /\bcc\b/i.test(element.getAttribute("aria-label") || element.getAttribute("data-tooltip") || "") &&
        visible(element)
    );
    if (ccToggle) {
      ccToggle.click();
      ccField = await kit.waitFor('div[role="dialog"] textarea[name="cc"]', 5000).catch(() => null);
    }
  }
  if (ccField && visible(ccField)) {
    ccField.focus();
    setFieldValue(ccField, kit.inputs.cc);
    if ((ccField.value || "").includes(kit.inputs.cc)) filled.push("cc");
    else leftForTheUser.push("cc");
  } else {
    leftForTheUser.push("cc (the Cc field didn't appear: add the copy yourself)");
  }
}

if (kit.inputs.subject) {
  const subjectField = dialog.querySelector('input[name="subjectbox"]');
  if (subjectField) {
    subjectField.focus();
    setFieldValue(subjectField, kit.inputs.subject);
    if (subjectField.value === kit.inputs.subject) filled.push("subject");
    else leftForTheUser.push("subject");
  } else {
    leftForTheUser.push("subject");
  }
}

if (kit.inputs.body) {
  const bodyField = Array.from(dialog.querySelectorAll('div[role="textbox"]')).find(
    (element) => /message body/i.test(element.getAttribute("aria-label") || "")
  );
  if (bodyField) {
    typeInto(bodyField, kit.inputs.body, false);
    if (bodyField.textContent.includes(String(kit.inputs.body).slice(0, 80))) filled.push("body");
    else leftForTheUser.push("body");
  } else {
    leftForTheUser.push("body");
  }
}

return {
  filled,
  leftForTheUser,
  note:
    "The draft is saved and stays open in the compose window; nothing has been sent. " +
    "Run send-new-message to send it, or close the window to keep it as a draft.",
};
