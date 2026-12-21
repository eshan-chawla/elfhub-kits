// Opens one conversation, clicks Forward in the message menu and fills the recipient and a note. Nothing is sent.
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

const moreButtons = kit
  .findAll('div[role="main"] button[aria-label], div[role="main"] [role="button"][aria-label]')
  .filter((button) => /^more message options$/i.test((button.getAttribute("aria-label") || "").trim()) && visible(button));
const moreButton = moreButtons[moreButtons.length - 1];
if (!moreButton) {
  throw new Error(
    "The More message options button wasn't found: check that Gmail's interface language is English."
  );
}
moreButton.click();

let forwardItem = null;
{
  const deadline = Date.now() + 5000;
  while (!forwardItem && Date.now() < deadline) {
    forwardItem =
      kit
        .findAll('[role="menuitem"], .J-N-Jz, span.ams')
        .find((element) => visible(element) && kit.text(element) === "Forward") || null;
    if (!forwardItem) await kit.sleep(150);
  }
}
if (!forwardItem) throw new Error("The Forward option wasn't found in the message menu.");
forwardItem.click();

let toField = null;
{
  const deadline = Date.now() + 10000;
  while (!toField && Date.now() < deadline) {
    toField =
      kit
        .findAll('input[aria-label="To recipients"]')
        .find((element) => visible(element) && !element.closest('div[role="dialog"]')) || null;
    if (!toField) await kit.sleep(200);
  }
}
if (!toField) throw new Error("The forward box didn't open.");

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
  let bodyField = null;
  const bodyDeadline = Date.now() + 5000;
  while (!bodyField && Date.now() < bodyDeadline) {
    bodyField =
      kit
        .findAll('div[role="textbox"][aria-label*="Message Body"]')
        .find((element) => visible(element) && !element.closest('div[role="dialog"]')) || null;
    if (!bodyField) await kit.sleep(150);
  }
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
    "The forward is drafted in the open conversation, with the quoted message below the note; nothing has been sent. " +
    "Run send-reply to send it.",
};
