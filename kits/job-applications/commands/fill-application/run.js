// Fills the application form in front of it and stops before Submit. Only what the inputs
// give is filled, and never: voluntary self-identification, legal declarations or consent,
// résumé/cover-letter uploads, or fields that load choices as you type (CAPTCHAs are never
// touched at all). Every fill is read back to confirm it stuck.

const host = location.hostname.toLowerCase();
const system =
  host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")
    ? "greenhouse"
    : host === "jobs.lever.co"
      ? "lever"
      : host === "jobs.ashbyhq.com"
        ? "ashby"
        : null;
if (!system) {
  throw new Error("This page isn't one of the kit's job boards. Open the application form (read-job-posting returns its address as applyLink) and run again.");
}

if (kit.inputs["job-link"]) {
  let wanted = "";
  try {
    const given = new URL(String(kit.inputs["job-link"]), location.href);
    wanted = given.hostname.replace(/^www\./, "") + given.pathname.replace(/\/+$/, "");
  } catch (badAddress) {
    wanted = "";
  }
  const here = location.hostname + location.pathname.replace(/\/+$/, "");
  if (wanted && here !== wanted) {
    throw new Error("The page in front is " + here + ", not the form at " + wanted + ". Open that page and run again.");
  }
}

const fullName = String(kit.inputs["full-name"] || "").trim();
const email = String(kit.inputs.email || "").trim();
const phone = String(kit.inputs.phone || "").trim();
const locationInput = String(kit.inputs.location || "").trim();

const SELF_IDENTIFICATION = /(gender|race|racial|ethnic|ethnicity|veteran|disability|disabled|sexual orientation|transgender|lgbtq|hispanic|latino|deaf|blind|pronouns|self[- ]?identif|demographic|equal (employment )?opportunity|\beeo\b)/i;
const LEGAL_DECLARATION = /(acknowledg|by submitting|i consent|consent to|my consent|i agree|agree to|i have read|certif|declaration|double[- ]?check|accuracy of (the|all|my)|privacy (policy|notice)|terms (of|and)|gdpr|data processing|marketing (emails|communications|messages)|future (job )?opportunit)/i;
const LINKS = /(linkedin|github|portfolio|website|twitter|x handle|blog|personal (site|url)|other url)/i;
const RESUME = /resume|\bcv\b/i;
const COVER_LETTER = /cover[ _-]?letter/i;
const CONTACT = /^(first name|last name|full name|legal name|name)\b|e-?mail|\bphone\b|mobile|telephone|^country$|location|\bcity\b|where do you (live|plan|work)/i;

function cleanQuestion(text) {
  return (text || "").replace(/\s+/g, " ").replace(/\s*[✱*]\s*$/, "").trim();
}
function normalized(text) {
  return (text || "").replace(/[^a-z0-9 ]/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
}
function purposeFor(questionText, kind) {
  if (kind === "file") return RESUME.test(questionText) ? "resume" : COVER_LETTER.test(questionText) ? "cover-letter" : "other";
  if (SELF_IDENTIFICATION.test(questionText)) return "self-identification";
  if (LEGAL_DECLARATION.test(questionText)) return "legal-declaration";
  if (LINKS.test(questionText)) return "links";
  if (CONTACT.test(questionText)) return "contact";
  return "screening";
}

// Sets a field's value the way a host's fill helper does, so the site's framework notices.
function setFieldValue(field, value) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

// The user's link lines: "Label: URL" or a URL alone.
const linkEntries = String(kit.inputs.links || "")
  .split(/\n+/).map((line) => line.trim()).filter(Boolean)
  .map((line) => {
    const labelled = line.match(/^(.+?):\s*(https?:\/\/\S+|www\.\S+)$/);
    if (labelled) return { label: labelled[1].trim(), url: labelled[2] };
    if (/^(https?:\/\/|www\.)/i.test(line)) return { label: "", url: line };
    return { label: line, url: "" };
  });
const usedLinks = new Set();
function linkFor(questionText) {
  for (let index = 0; index < linkEntries.length; index += 1) {
    if (usedLinks.has(index)) continue;
    const entry = linkEntries[index];
    let keyword = "";
    if (entry.label) keyword = normalized(entry.label).split(" ")[0];
    else if (/linkedin\./i.test(entry.url)) keyword = "linkedin";
    else if (/github\./i.test(entry.url)) keyword = "github";
    else if (/twitter\.com|x\.com/i.test(entry.url)) keyword = "twitter";
    if (!keyword && entry.url) keyword = "website";
    if (keyword && normalized(questionText).includes(keyword)) {
      usedLinks.add(index);
      return entry;
    }
  }
  return null;
}

// The user's answer lines: "Question: answer".
const answerEntries = String(kit.inputs.answers || "")
  .split(/\n+/).map((line) => line.trim()).filter(Boolean)
  .map((line) => {
    const split = line.indexOf(":");
    if (split < 0) return null;
    return { question: line.slice(0, split).trim(), answer: line.slice(split + 1).trim() };
  })
  .filter(Boolean);
const usedAnswers = new Set();
function answerFor(questionText) {
  let best = null;
  for (let index = 0; index < answerEntries.length; index += 1) {
    if (usedAnswers.has(index)) continue;
    const candidate = answerEntries[index];
    const candidateKey = normalized(candidate.question);
    const questionKey = normalized(questionText);
    if (!candidateKey) continue;
    const matches = candidateKey === questionKey
      || (candidateKey.length >= 10 && (questionKey.includes(candidateKey) || candidateKey.includes(questionKey)));
    if (matches && (!best || candidateKey.length > normalized(answerEntries[best].question).length)) best = index;
  }
  if (best === null) return null;
  usedAnswers.add(best);
  return answerEntries[best].answer;
}

// Which choice in a list matches the user's answer: exact, then starts-with, then contains.
function matchingChoice(answer, choices) {
  const wanted = normalized(answer);
  if (!wanted) return null;
  for (const choice of choices) if (normalized(choice) === wanted) return choice;
  for (const choice of choices) if (normalized(choice).startsWith(wanted)) return choice;
  for (const choice of choices) if (wanted.length >= 3 && normalized(choice).includes(wanted)) return choice;
  return null;
}

const filled = [];
const leftForTheUser = [];
const notes = [];

function leave(question, reason) {
  leftForTheUser.push(question + " — " + reason);
}
function accept(question) {
  filled.push(question);
}

async function ready() {
  while (document.readyState !== "complete" && kit.timeLeft() > 15000) await kit.sleep(200);
  await kit.sleep(400);
}

function fillTextInput(control, question, value) {
  if (!control || !value) return false;
  control.focus();
  setFieldValue(control, value);
  const got = (control.value || "").trim();
  if (got === value.trim()) return true;
  // Phone widgets reformat as they go; the same digits in the same order is the same number.
  const gotDigits = got.replace(/\D/g, "");
  const wantedDigits = value.trim().replace(/\D/g, "");
  return wantedDigits.length >= 6 && gotDigits === wantedDigits;
}

// ---------- Greenhouse ----------
async function fillGreenhouse() {
  const form = kit.find("#application-form");
  if (!form) {
    if (kit.find("tr.job-post")) throw new Error("This is the board, not an application form. Open a job posting (list-open-roles returns each role's link); its form is on the posting page.");
    throw new Error("No application form is on this page. Open the job posting (a Greenhouse posting page holds its own application form) and run again.");
  }
  await kit.waitFor("#first_name, input[name=first_name]", 10000);
  await ready();
  // The form draws some fields after the document loads; two reads of the field count, a
  // moment apart, must agree before anything is filled.
  const fieldCount = () =>
    Array.from(form.querySelectorAll("input, textarea, select")).filter(
      (control) => control.type !== "hidden" && !String(control.className || "").includes("requiredInput") && !(control.id || "").startsWith("iti-")
    ).length;
  let lastFieldCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = fieldCount();
    if (current > 0 && current === lastFieldCount) break;
    lastFieldCount = current;
    await kit.sleep(700);
  }
  const demographic = kit.find("#demographic-section");

  function labelFor(control) {
    const byFor = control.id ? form.querySelector('label[for="' + control.id + '"]') : null;
    if (byFor) return kit.text(byFor);
    const byAria = control.getAttribute("aria-label");
    if (byAria) return byAria;
    for (const id of (control.getAttribute("aria-labelledby") || "").split(" ")) {
      const labelElement = document.getElementById(id);
      if (labelElement && labelElement !== control) return kit.text(labelElement);
    }
    return "";
  }
  function isRequired(control, labelText) {
    if (control && (control.required || control.getAttribute("aria-required") === "true")) return true;
    const wrapper = control ? control.closest("div.field-wrapper, div.select, div.text-input-wrapper") : null;
    if (wrapper && wrapper.querySelector('[required], [aria-required="true"]')) return true;
    return /\s[✱*]$/.test((labelText || "").trim());
  }

  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts.slice(0, -1).join(" ") || nameParts[0] || "";
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : "";

  async function selectReactOption(combobox, choice) {
    const control = combobox.closest(".select__control") || combobox.parentElement;
    const press = (type) => control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
    const menuId = "react-select-" + (combobox.id || "") + "-listbox";
    let menu = null;
    for (let attempt = 0; attempt < 2 && !menu; attempt += 1) {
      press("mousedown");
      press("mouseup");
      press("click");
      for (let tries = 0; tries < 15 && kit.timeLeft() > 3000; tries += 1) {
        await kit.sleep(140);
        menu = document.getElementById(menuId);
        if (menu && menu.querySelectorAll("[role=option]").length) break;
        menu = null;
      }
    }
    if (!menu) {
      combobox.blur();
      return false;
    }
    const options = kit.findAll("[role=option]").filter((option) => menu.contains(option));
    const chosen = options.find((option) => matchingChoice(choice, [kit.text(option)])) || null;
    if (!chosen) {
      combobox.blur();
      return false;
    }
    for (const type of ["mousedown", "mouseup", "click"]) chosen.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
    await kit.sleep(300);
    combobox.blur();
    // The site shows its own label for the chosen value (a country's dial code, say), so check
    // that a choice is now in the control and the menu closed, not what the label says.
    const hasChoice = Boolean(control.querySelector(".select__single-value, .select__multi-value"));
    return hasChoice && combobox.getAttribute("aria-expanded") !== "true";
  }

  for (const control of form.querySelectorAll("input, textarea, select")) {
    if (control.type === "hidden" || String(control.className || "").includes("requiredInput")) continue;
    if ((control.id || "").startsWith("iti-")) continue;
    const insideDemographic = demographic && demographic.contains(control);
    const labelText = cleanQuestion(labelFor(control));
    const required = isRequired(control, labelText);
    const kind = control.type === "file" ? "file"
      : control.getAttribute("role") === "combobox" ? "dropdown"
      : control.tagName === "TEXTAREA" ? "long text"
      : "text";
    const purpose = insideDemographic ? "self-identification" : purposeFor(labelText, kind);
    const question = labelText || control.id || "a field";

    if (purpose === "self-identification") {
      leave(question, "voluntary self-identification; the kit never fills these");
      continue;
    }
    if (purpose === "legal-declaration") {
      leave(question, "a legal declaration or consent; the kit never fills these");
      continue;
    }
    if (kind === "file") {
      const named = control.id || control.name || question;
      leave(RESUME.test(named) ? "Resume" : COVER_LETTER.test(named) ? "Cover letter" : question,
        (required ? "required" : "optional") + " file upload; attach it yourself");
      continue;
    }
    if (control.id === "candidate-location" || /location \(city\)/i.test(labelText)) {
      leave(question, "loads choices as you type; fill it yourself" + (locationInput ? " (the location input can't fill this kind of field)" : ""));
      continue;
    }

    if (control.id === "first_name") {
      if (firstName && fillTextInput(control, question, firstName)) accept("First Name"); else leave("First Name", "couldn't fill the name");
      continue;
    }
    if (control.id === "last_name") {
      if (lastName) { if (fillTextInput(control, question, lastName)) accept("Last Name"); else leave("Last Name", "couldn't fill the name"); }
      else leave("Last Name", "the name given has only one word");
      continue;
    }
    if (control.id === "email") {
      if (fillTextInput(control, question, email)) accept("Email"); else leave("Email", "couldn't fill the email address");
      continue;
    }
    if (control.id === "phone") {
      if (phone) { if (fillTextInput(control, question, phone)) accept("Phone"); else leave("Phone", "couldn't fill the phone number"); }
      else leave("Phone", required ? "required; no phone number was given" : "optional; no phone number was given");
      continue;
    }

    if (kind === "dropdown") {
      const answer = answerFor(question);
      if (!answer) {
        leave(question, (required ? "required" : "optional") + " question; no answer was given for it");
        continue;
      }
      if (await selectReactOption(control, answer)) accept(question);
      else {
        leave(question, 'no choice "' + answer + '" in this dropdown; pick one yourself');
        notes.push('the answer "' + answer + '" didn\'t match a choice of "' + question.slice(0, 50) + '"');
      }
      continue;
    }

    // A text field, textarea or link field.
    const link = purpose === "links" ? linkFor(question) : null;
    if (link) {
      if (fillTextInput(control, question, link.url)) accept(question);
      else leave(question, "couldn't fill the link");
      continue;
    }
    const answer = answerFor(question);
    if (answer) {
      if (fillTextInput(control, question, answer)) accept(question);
      else leave(question, "couldn't fill it with the answer given");
    } else {
      leave(question, (required ? "required" : "optional") + " question; no answer was given for it");
    }
  }
}

// ---------- Lever ----------
async function fillLever() {
  const form = kit.find("#application-form");
  const items = kit.findAll("li.application-question");
  if (!form || !items.length) {
    if (kit.find(".posting-headline")) throw new Error("This is the posting, not the application form. Open the posting's apply page (the posting's address with /apply at the end) and run again.");
    throw new Error("No application form is on this page. Open the posting's apply page (read-job-posting returns it as applyLink) and run again.");
  }
  // Two reads of the question count, a moment apart, must agree before anything is filled.
  let lastItemCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = kit.findAll("li.application-question").length;
    if (current > 0 && current === lastItemCount) break;
    lastItemCount = current;
    await kit.sleep(700);
  }

  for (const item of items) {
    const questionText = cleanQuestion(kit.text(item.querySelector(".application-label"))) || cleanQuestion(kit.text(item.querySelector("label")));
    const itemText = kit.text(item);
    const required = /✱/.test(itemText);
    const select = item.querySelector("select");
    const textarea = item.querySelector("textarea");
    const radios = item.querySelectorAll('input[type="radio"]');
    const checkboxes = item.querySelectorAll('input[type="checkbox"]');
    const textInput = item.querySelector('input:not([type="radio"]):not([type="checkbox"]):not([type="file"])');
    const hasFileField = Boolean(item.querySelector('a[class*="resume-upload"], input[type="file"]')) || /^resume\/cv/i.test(questionText);

    const kind = hasFileField ? "file"
      : select ? "dropdown"
      : textarea ? "long text"
      : radios.length ? (radios.length === 2 && Array.from(radios).every((radio) => /^yes$|^no$/i.test(kit.text(radio.closest("label")).trim())) ? "yes-no" : "choice")
      : checkboxes.length ? (checkboxes.length > 1 ? "choose any" : "checkbox")
      : textInput && textInput.id === "location-input" ? "autocomplete"
      : "text";
    const purpose = purposeFor(questionText, kind);

    if (purpose === "self-identification") { leave(questionText, "voluntary self-identification; the kit never fills these"); continue; }
    if (purpose === "legal-declaration") { leave(questionText, "a legal declaration or consent; the kit never fills these"); continue; }
    if (kind === "file") { leave(questionText, (required ? "required" : "optional") + " file upload; attach it yourself"); continue; }
    if (kind === "autocomplete") { leave(questionText, "loads choices as you type; fill it yourself"); continue; }

    if (textInput && (textInput.name === "name" || /full name/i.test(questionText))) {
      if (fillTextInput(textInput, questionText, fullName)) accept(questionText); else leave(questionText, "couldn't fill the name");
      continue;
    }
    if (textInput && textInput.name === "email") {
      if (fillTextInput(textInput, questionText, email)) accept(questionText); else leave(questionText, "couldn't fill the email address");
      continue;
    }
    if (textInput && textInput.name === "phone") {
      if (phone) { if (fillTextInput(textInput, questionText, phone)) accept(questionText); else leave(questionText, "couldn't fill the phone number"); }
      else leave(questionText, "optional; no phone number was given");
      continue;
    }

    if (kind === "dropdown") {
      const choices = Array.from(select.options).map((option) => kit.text(option)).filter((text) => text && !/^(select|choose|click here|please select)/i.test(text));
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const chosen = matchingChoice(answer, choices);
      if (!chosen) { leave(questionText, 'no choice "' + answer + '" in this dropdown; pick one yourself'); continue; }
      const option = Array.from(select.options).find((candidate) => kit.text(candidate) === chosen);
      setFieldValue(select, option.value);
      if (kit.text(select.options[select.selectedIndex]) === chosen) accept(questionText); else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "yes-no" || kind === "choice") {
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const chosen = matchingChoice(answer, Array.from(radios).map((radio) => kit.text(radio.closest("label"))));
      const radio = Array.from(radios).find((candidate) => kit.text(candidate.closest("label")) === chosen);
      if (!radio) { leave(questionText, 'no choice "' + answer + '" here; pick one yourself'); continue; }
      radio.click();
      if (radio.checked) accept(questionText); else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "choose any" || kind === "checkbox") {
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const wanted = answer.split(/\s*[;|]\s*|,\s*(?=[A-Z])/).map((part) => part.trim()).filter(Boolean);
      const targets = Array.from(checkboxes).filter((checkbox) => wanted.some((part) => matchingChoice(part, [kit.text(checkbox.closest("label"))])));
      if (!targets.length) { leave(questionText, 'no matching choices for "' + answer + '"; tick them yourself'); continue; }
      let allStuck = true;
      for (const checkbox of targets) { checkbox.click(); if (!checkbox.checked) allStuck = false; }
      if (allStuck) accept(questionText); else leave(questionText, "couldn't tick all the choices given");
      continue;
    }

    const link = purpose === "links" ? linkFor(questionText) : null;
    if (link) {
      if (fillTextInput(textInput, questionText, link.url)) accept(questionText); else leave(questionText, "couldn't fill the link");
      continue;
    }
    const answer = answerFor(questionText);
    if (answer) {
      if (fillTextInput(textInput || textarea, questionText, answer)) accept(questionText); else leave(questionText, "couldn't fill it with the answer given");
    } else {
      leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it");
    }
  }
}

// ---------- Ashby ----------
async function fillAshby() {
  let appeared = true;
  try {
    await kit.waitFor(".ashby-application-form-container", 15000);
  } catch (notThere) {
    appeared = false;
  }
  const container = kit.find(".ashby-application-form-container");
  if (!container || !appeared) {
    if (kit.find("div.ashby-job-posting-description")) throw new Error("This is the posting, not the application form. Open the posting's Application page (the posting's address with /application at the end) and run again.");
    throw new Error("No application form is on this page. Open the posting's Application page (read-job-posting returns it as applyLink) and run again.");
  }
  await kit.waitFor("div.ashby-application-form-field-entry", 10000);
  await ready();
  // Two reads of the question count, a moment apart, must agree before anything is filled.
  let lastEntryCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = kit.findAll("div.ashby-application-form-field-entry").length;
    if (current > 0 && current === lastEntryCount) break;
    lastEntryCount = current;
    await kit.sleep(700);
  }

  for (const entry of kit.findAll("div.ashby-application-form-field-entry")) {
    const questionText = cleanQuestion(kit.text(entry.querySelector(".ashby-application-form-question-title")));
    const path = entry.getAttribute("data-field-path") || "";
    const required = Boolean(entry.querySelector('[required], [class*="required"]'));
    const input = entry.querySelector("input, textarea, select");
    if (!input && !entry.querySelector(".ashby-application-form-input-yesno, [class*=ashby-application-form-input-yesno]")) {
      continue;
    }

    const kind = entry.querySelector('input[type="file"], .ashby-application-form-input-file') ? "file"
      : entry.querySelector("select") ? "dropdown"
      : entry.querySelector("textarea, .ashby-application-form-input-textarea") ? "long text"
      : entry.querySelector('.ashby-application-form-input-yesno, [class*=ashby-application-form-input-yesno]') ? "yes-no"
      : entry.querySelector('.ashby-application-form-input-autocomplete, [class*="autocomplete"]') || /_systemfield_location/.test(path) ? "autocomplete"
      : "text";
    const purpose = /_systemfield_(name|email|phone|location)/.test(path) ? "contact" : /_systemfield_resume/.test(path) ? "resume" : purposeFor(questionText, kind);

    if (purpose === "self-identification") { leave(questionText, "voluntary self-identification; the kit never fills these"); continue; }
    if (purpose === "legal-declaration") { leave(questionText, "a legal declaration or consent; the kit never fills these"); continue; }
    if (kind === "file") { leave(questionText, (required ? "required" : "optional") + " file upload; attach it yourself"); continue; }
    if (kind === "autocomplete") { leave(questionText, "loads choices as you type; fill it yourself"); continue; }

    if (/_systemfield_name/.test(path) || /^(full|legal)? ?name$/i.test(questionText)) {
      if (fillTextInput(input, questionText, fullName)) accept(questionText); else leave(questionText, "couldn't fill the name");
      continue;
    }
    if (/_systemfield_email/.test(path) || /^e-?mail/i.test(questionText)) {
      if (fillTextInput(input, questionText, email)) accept(questionText); else leave(questionText, "couldn't fill the email address");
      continue;
    }
    if (/\bphone\b|mobile/i.test(questionText)) {
      if (phone) { if (fillTextInput(input, questionText, phone)) accept(questionText); else leave(questionText, "couldn't fill the phone number"); }
      else leave(questionText, (required ? "required" : "optional") + "; no phone number was given");
      continue;
    }
    if (kind === "yes-no") {
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const chosen = matchingChoice(answer, ["Yes", "No"]);
      const button = chosen ? Array.from(entry.querySelectorAll("button")).find((candidate) => kit.text(candidate).toLowerCase() === chosen.toLowerCase()) : null;
      if (!button) { leave(questionText, 'answer "' + answer + '" isn\'t Yes or No'); continue; }
      button.click();
      await kit.sleep(200);
      if (button.getAttribute("aria-pressed") === "true") accept(questionText); else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "dropdown") {
      const select = entry.querySelector("select");
      const choices = Array.from(select.options).map((option) => kit.text(option)).filter(Boolean);
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const chosen = matchingChoice(answer, choices);
      if (!chosen) { leave(questionText, 'no choice "' + answer + '" in this dropdown; pick one yourself'); continue; }
      const option = Array.from(select.options).find((candidate) => kit.text(candidate) === chosen);
      setFieldValue(select, option.value);
      if (kit.text(select.options[select.selectedIndex]) === chosen) accept(questionText); else leave(questionText, "couldn't choose it");
      continue;
    }

    const link = purpose === "links" ? linkFor(questionText) : null;
    if (link) {
      if (fillTextInput(input, questionText, link.url)) accept(questionText); else leave(questionText, "couldn't fill the link");
      continue;
    }
    const answer = answerFor(questionText) || (/^location$|\bcity\b/i.test(questionText) && kind === "text" ? locationInput : "");
    if (answer) {
      if (fillTextInput(input, questionText, answer)) accept(questionText); else leave(questionText, "couldn't fill it with the answer given");
    } else {
      leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it");
    }
  }
}

if (system === "greenhouse") await fillGreenhouse();
else if (system === "lever") await fillLever();
else await fillAshby();

const result = { filled, leftForTheUser };
if (notes.length) result.note = [...new Set(notes)].join("; ");
if (!filled.length) {
  result.note = (result.note ? result.note + "; " : "") + "nothing could be filled — check that this is the right form and the inputs cover it";
}
return result;
