// Opens one conversation, clicks Forward and fills the recipient and a note. Nothing is sent.
const MSG = 'div[role="main"] div[data-legacy-message-id], div[role="main"] div.adn';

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
  await kit.waitFor(MSG, 20000);
} catch (waitingError) {
  throw new Error(
    "The conversation didn't open: check the thread id (it comes from list-inbox or search-messages), " +
      "and that the conversation isn't in Spam or Trash."
  );
}

const forwardButtons = kit
  .findAll('[role="button"][aria-label], [role="button"][data-tooltip]')
  .filter((button) => {
    const label = (button.getAttribute("aria-label") || button.getAttribute("data-tooltip") || "").trim();
    return /^forward$/i.test(label) && visible(button);
  });
const forwardButton = forwardButtons[forwardButtons.length - 1];
if (!forwardButton) {
  throw new Error("The Forward button wasn't found: check that Gmail's interface language is English.");
}
forwardButton.click();

let toField = null;
try {
  toField = await kit.waitFor('div[role="dialog"] textarea[name="to"]', 10000);
} catch (waitingError) {
  throw new Error("The forward window didn't open.");
}
const dialog = toField.closest('div[role="dialog"]');

const filled = [];
const leftForTheUser = [];

if (kit.inputs.to) {
  toField.focus();
  setFieldValue(toField, kit.inputs.to);
  if ((toField.value || "").includes(kit.inputs.to)) filled.push("to");
  else leftForTheUser.push("to");
} else {
  leftForTheUser.push("to");
}

if (kit.inputs.body) {
  const bodyField = Array.from(dialog.querySelectorAll('div[role="textbox"]')).find(
    (element) => /message body/i.test(element.getAttribute("aria-label") || "")
  );
  if (bodyField) {
    typeInto(bodyField, kit.inputs.body, true);
    if (bodyField.textContent.includes(String(kit.inputs.body).slice(0, 80))) {
      filled.push("note (above the forwarded message)");
    } else {
      leftForTheUser.push("note");
    }
  } else {
    leftForTheUser.push("note");
  }
}

return {
  filled,
  leftForTheUser,
  note:
    "The forward is drafted in the open compose window, with the quoted conversation below; nothing has been sent. " +
    "Run send-new-message to send it.",
};
