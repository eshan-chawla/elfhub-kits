// Opens one conversation, clicks Reply and types the reply text. Nothing is sent.
const MSG = 'div[role="main"] div[data-legacy-message-id], div[role="main"] div.adn';

function visible(element) {
  return Boolean(element.offsetParent || element.getClientRects().length);
}

function typeInto(element, text) {
  element.focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.addRange(range);
  document.execCommand("insertText", false, text);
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

const replyButtons = kit
  .findAll('[role="button"][aria-label], [role="button"][data-tooltip]')
  .filter((button) => {
    const label = (button.getAttribute("aria-label") || button.getAttribute("data-tooltip") || "").trim();
    return /^reply$/i.test(label) && visible(button);
  });
const replyButton = replyButtons[replyButtons.length - 1];
if (!replyButton) {
  throw new Error("The Reply button wasn't found: check that Gmail's interface language is English.");
}
replyButton.click();

let bodyField = null;
while (!bodyField && kit.timeLeft() > 2000) {
  bodyField =
    kit
      .findAll('div[role="textbox"][aria-label*="Message Body"]')
      .find((element) => visible(element) && !element.closest('div[role="dialog"]')) || null;
  if (!bodyField) await kit.sleep(200);
}
if (!bodyField) throw new Error("The reply box didn't open after clicking Reply.");

typeInto(bodyField, String(kit.inputs.body));
if (!bodyField.textContent.includes(String(kit.inputs.body).slice(0, 80))) {
  throw new Error("The reply text didn't go into the reply box.");
}

return {
  filled: ["reply"],
  leftForTheUser: [],
  note:
    "The reply is drafted in the open conversation and Gmail saves it as a draft; nothing has been sent. " +
    "Run send-reply to send it. If you close the conversation, the draft waits in Drafts.",
};
