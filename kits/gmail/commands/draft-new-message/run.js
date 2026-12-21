// Opens a new compose window and fills To, Cc, Subject and the body. Nothing is sent.
const COMPOSE_TO = 'div[role="dialog"] input[aria-label="To recipients"]';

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

async function waitForVisible(scope, selector, milliseconds) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    const found = Array.from(scope.querySelectorAll(selector)).find(visible);
    if (found) return found;
    await kit.sleep(150);
  }
  return null;
}

// The compose window draws in pieces: wait until the To field and the body box are both there.
let dialog = null;
let bodyField = null;
try {
  await kit.waitFor(COMPOSE_TO, 20000);
} catch (waitingError) {
  throw new Error("The compose window didn't open: are you signed in to Gmail in this window?");
}
{
  const deadline = Date.now() + 10000;
  while (!dialog && Date.now() < deadline) {
    for (const candidate of kit.findAll('div[role="dialog"]')) {
      if (!visible(candidate)) continue;
      const toBox = candidate.querySelector('input[aria-label="To recipients"]');
      const messageBox = Array.from(candidate.querySelectorAll('div[role="textbox"]')).find(
        (element) => /message body/i.test(element.getAttribute("aria-label") || "") && visible(element)
      );
      if (toBox && visible(toBox) && messageBox) {
        dialog = candidate;
        bodyField = messageBox;
        break;
      }
    }
    if (!dialog) await kit.sleep(150);
  }
}
if (!dialog) throw new Error("The compose window didn't open properly.");

const filled = [];
const leftForTheUser = [];

function recipientChips(scope) {
  const input = scope.querySelector('input[aria-label="To recipients"]');
  const listbox = input ? input.closest('[role="listbox"]') : null;
  if (!listbox) return [];
  return Array.from(listbox.querySelectorAll(".akl"))
    .map((chip) => (chip.textContent || "").trim())
    .filter(Boolean);
}

const toField = dialog.querySelector('input[aria-label="To recipients"]');
if (kit.inputs.to) {
  // Type each address and press Enter, as a person would, so Gmail turns it into a recipient chip.
  const addresses = String(kit.inputs.to)
    .split(/[,;]+/)
    .map((address) => address.trim())
    .filter(Boolean);
  const chipped = [];
  for (const address of addresses) {
    toField.focus();
    const before = recipientChips(dialog).length;
    document.execCommand("insertText", false, address);
    await kit.sleep(300);
    for (const type of ["keydown", "keyup"]) {
      toField.dispatchEvent(
        new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
      );
    }
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline && recipientChips(dialog).length <= before) await kit.sleep(100);
    if (recipientChips(dialog).some((chip) => chip.toLowerCase().includes(address.toLowerCase()))) {
      chipped.push(address);
    }
  }
  if (chipped.length === addresses.length) {
    filled.push("to");
  } else {
    leftForTheUser.push(
      "to (" + (addresses.length - chipped.length) + " address(es) didn't become a recipient: check them by hand)"
    );
  }
} else {
  leftForTheUser.push("to");
}

if (kit.inputs.cc) {
  let ccField = await waitForVisible(dialog, 'input[aria-label="CC recipients"]', 300);
  if (!ccField) {
    let ccToggle = null;
    const toggleDeadline = Date.now() + 3000;
    while (!ccToggle && Date.now() < toggleDeadline) {
      ccToggle =
        Array.from(dialog.querySelectorAll('[role="button"], [role="link"], [data-tooltip]')).find(
          (element) =>
            /^add cc\b/i.test((element.getAttribute("aria-label") || element.getAttribute("data-tooltip") || "").trim()) &&
            visible(element)
        ) || null;
      if (!ccToggle) await kit.sleep(150);
    }
    if (ccToggle) {
      ccToggle.click();
      ccField = await waitForVisible(dialog, 'input[aria-label="CC recipients"]', 5000);
    }
  }
  if (ccField) {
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
  typeInto(bodyField, kit.inputs.body, false);
  if (bodyField.textContent.includes(String(kit.inputs.body).slice(0, 80))) filled.push("body");
  else leftForTheUser.push("body");
}

return {
  filled,
  leftForTheUser,
  note:
    "The draft is saved and stays open in the compose window; nothing has been sent. " +
    "Run send-new-message to send it, or close the window to keep it as a draft.",
};
