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
  return (text || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // accents off: "Côte d'Ivoire" ≈ "Cote d'Ivoire"
    .replace(/[^a-z0-9 ]/gi, " ")
    .replace(/\s+/g, " ")
    .trim().toLowerCase();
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
// Every question on the form in front, collected before anything is filled, so an answer
// line can be used only when exactly one question on the form fits it.
const formQuestions = [];
function questionFits(candidateKey, questionKey) {
  return questionKey.includes(candidateKey) || candidateKey.includes(questionKey);
}
// The user's answer for one question on the form. An exact match wins. A partial match is
// used only when exactly one question on the whole form fits it, so one answer can't land on
// a similar question ("Are you authorized to work…" vs "Do you require sponsorship to work…").
// An empty question label is never matched.
function answerFor(questionText) {
  const questionKey = normalized(questionText);
  if (!questionKey) return null;
  let exact = null;
  let best = null;
  for (let index = 0; index < answerEntries.length; index += 1) {
    if (usedAnswers.has(index)) continue;
    const candidateKey = normalized(answerEntries[index].question);
    if (!candidateKey) continue;
    if (candidateKey === questionKey) {
      if (exact === null) exact = index;
      continue;
    }
    const fitsOnlyThisQuestion =
      candidateKey.length >= 10 && questionKey.length >= 5 && questionFits(candidateKey, questionKey)
      && formQuestions.filter((other) => {
        const otherKey = normalized(other);
        return otherKey && otherKey.length >= 5 && questionFits(candidateKey, otherKey);
      }).length === 1;
    if (fitsOnlyThisQuestion && (best === null || candidateKey.length > normalized(answerEntries[best].question).length)) best = index;
  }
  const chosen = exact !== null ? exact : best;
  if (chosen === null) return null;
  usedAnswers.add(chosen);
  return answerEntries[chosen].answer;
}

// True when one text appears inside the other as whole words, so "no" isn't in
// "none of the above", "male" isn't in "female" and "india" isn't in "british indian ocean territory".
function containsWholeWords(haystack, needle) {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^| )" + escaped + "( |$)").test(haystack);
}
// Two texts are the same choice only when they're equal: one inside the other isn't enough
// ("United States" vs "United States Minor Outlying Islands").
function sameChoice(one, other) {
  const a = normalized(one);
  return Boolean(a && a === normalized(other));
}

// Chooses one option from a question's WHOLE list of choices. The choice's own text wins, then
// the same text apart from case, accents and punctuation; otherwise the answer must appear in a
// choice as whole words, and in only that one. An answer that says more than a choice does
// ("No preference" for "No") is never cut down to it. If none or several fit, nothing is chosen
// and the ones that fit come back, so the question can be left for the user with them listed.
function chooseOption(answer, choices) {
  const plain = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const texts = [...new Set(choices.map(plain).filter(Boolean))];
  const settle = (fitting) => ({ chosen: fitting.length === 1 ? fitting[0] : null, matches: fitting });
  const given = plain(answer).toLowerCase();
  if (!given) return settle([]);
  const same = texts.filter((text) => text.toLowerCase() === given);
  if (same.length) return settle(same);
  const wanted = normalized(answer);
  if (!wanted) return settle([]);
  const alike = texts.filter((text) => normalized(text) === wanted);
  if (alike.length) return settle(alike);
  return settle(texts.filter((text) => containsWholeWords(normalized(text), wanted)));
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
// Every choice the kit fills is reported with the exact option chosen, so the user can check it.
function acceptChoice(question, chosenText) {
  filled.push(question + " — " + chosenText);
}
// Why an answer couldn't be turned into a choice: several choices fit it (they're listed), or none did.
function choiceMessage(answer, matches, where) {
  if (matches && matches.length > 1) {
    const shown = matches.slice(0, 5).join("; ") + (matches.length > 5 ? "; and " + (matches.length - 5) + " more" : "");
    return '"' + answer + '" fits several choices (' + shown + '); pick one yourself';
  }
  return 'no choice "' + answer + '" ' + (where || "here") + "; pick one yourself";
}

async function ready() {
  while (document.readyState !== "complete" && kit.timeLeft() > 15000) await kit.sleep(200);
  await kit.sleep(400);
}

function fillTextInput(control, question, value) {
  // A dead element (the page redrew the form as it hydrated) would take the value and read
  // it back from a node nothing on the page can see: only live elements count as filled.
  if (!control || !value || !document.contains(control)) return false;
  control.focus();
  setFieldValue(control, value);
  const got = (control.value || "").trim();
  if (document.contains(control) && got === value.trim()) return true;
  // Phone widgets reformat as they go; the same digits in the same order is the same number.
  const gotDigits = got.replace(/\D/g, "");
  const wantedDigits = value.trim().replace(/\D/g, "");
  return wantedDigits.length >= 6 && document.contains(control) && gotDigits === wantedDigits;
}

// ---------- Greenhouse ----------
async function fillGreenhouse() {
  let form = kit.find("#application-form");
  if (!form) {
    if (kit.find("tr.job-post")) throw new Error("This is the board, not an application form. Open a job posting (list-open-roles returns each role's link); its form is on the posting page.");
    throw new Error("No application form is on this page. Open the job posting (a Greenhouse posting page holds its own application form) and run again.");
  }
  await kit.waitFor("#first_name, input[name=first_name]", 10000);
  await ready();
  // The form draws some fields after the document loads, and the page can replace its whole
  // markup while it hydrates — every element captured earlier would then be dead, and fills
  // on it would look successful while nothing reached the page. Two reads a moment apart
  // must agree on the form ELEMENT ITSELF and its field count before anything is filled.
  const fieldCount = (aForm) =>
    Array.from(aForm.querySelectorAll("input, textarea, select")).filter(
      (control) => control.type !== "hidden" && !String(control.className || "").includes("requiredInput") && !(control.id || "").startsWith("iti-")
    ).length;
  let stableForm = null;
  let lastFieldCount = -1;
  for (let tries = 0; tries < 15 && kit.timeLeft() > 8000; tries += 1) {
    const currentForm = kit.find("#application-form");
    if (currentForm) form = currentForm;
    const current = fieldCount(form);
    if (current > 0 && current === lastFieldCount && form === stableForm) break;
    stableForm = form;
    lastFieldCount = current;
    await kit.sleep(700);
  }
  let demographic = kit.find("#demographic-section");

  // Every question's label, collected up front so an answer line goes to exactly one question.
  formQuestions.length = 0;
  for (const control of form.querySelectorAll("input, textarea, select")) {
    if (control.type === "hidden" || String(control.className || "").includes("requiredInput")) continue;
    if ((control.id || "").startsWith("iti-")) continue;
    formQuestions.push(cleanQuestion(labelFor(control)));
  }

  function labelFor(control) {
    const byFor = control.id ? document.querySelector('label[for="' + control.id + '"]') : null;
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

  // Picks in a Greenhouse dropdown (a react-select). The choice is made from the menu's WHOLE
  // option list, and what ends up selected is verified afterwards against the option the site
  // itself marks selected — the control can show its own label for the value (a country's dial
  // code, say), so the control's visible text alone can't be trusted.
  async function selectReactOption(combobox, answer) {
    const control = combobox.closest(".select__control") || combobox.parentElement;
    const press = (type) => control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
    const menuId = "react-select-" + (combobox.id || "") + "-listbox";
    const optionCount = (menu) => menu.querySelectorAll("[role=option]").length;
    const openMenu = async () => {
      let menu = document.getElementById(menuId);
      if (menu && optionCount(menu)) return menu;
      for (let attempt = 0; attempt < 2 && !menu; attempt += 1) {
        press("mousedown");
        press("mouseup");
        press("click");
        for (let tries = 0; tries < 15 && kit.timeLeft() > 3000; tries += 1) {
          await kit.sleep(140);
          menu = document.getElementById(menuId);
          if (menu && optionCount(menu)) break;
          menu = null;
        }
      }
      if (!menu) return null;
      // The list can keep loading after the menu opens (and only ever narrows by typing, which
      // the kit never does): two counts a moment apart must agree, so the whole list was seen.
      let lastCount = -1;
      for (let tries = 0; tries < 10 && kit.timeLeft() > 3000; tries += 1) {
        const current = optionCount(menu);
        if (current > 0 && current === lastCount) break;
        lastCount = current;
        await kit.sleep(250);
      }
      return menu;
    };
    const closeMenu = () => {
      combobox.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      combobox.blur();
    };

    const menu = await openMenu();
    if (!menu) {
      closeMenu();
      return { chosen: null, matches: [], problem: "menu" };
    }
    const options = kit.findAll("[role=option]").filter((option) => menu.contains(option));
    const pick = chooseOption(answer, options.map((option) => kit.text(option)));
    if (!pick.chosen) {
      closeMenu();
      return { chosen: null, matches: pick.matches, problem: pick.matches.length > 1 ? "several" : "none" };
    }
    const chosen = options.find((option) => kit.text(option).replace(/\s+/g, " ").trim() === pick.chosen);
    for (const type of ["mousedown", "mouseup", "click"]) chosen.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
    await kit.sleep(300);
    // Verify what the site really selected: the option marked selected when the list is opened
    // again, whose text is the option's own text whatever the control shows.
    let verified = false;
    let shows = "";
    const single = control.querySelector(".select__single-value, .select__multi-value");
    shows = single ? kit.text(single) : "";
    if (shows && sameChoice(shows, pick.chosen)) verified = true;
    if (!verified) {
      const openAgain = await openMenu();
      if (openAgain) {
        const marked = Array.from(openAgain.querySelectorAll("[aria-selected=\"true\"]"));
        verified = marked.some((option) => normalized(kit.text(option)) === normalized(pick.chosen));
        closeMenu();
      } else {
        combobox.blur();
      }
    }
    if (verified) return { chosen: pick.chosen, matches: [pick.chosen] };
    // What ended up selected couldn't be verified: clear it when the control offers a clear
    // button (that's the safe way), and say so either way so the user checks this dropdown.
    const clearButton = control.querySelector(".select__clear-indicator, [class*='clear-indicator']");
    let cleared = false;
    if (clearButton) {
      for (const type of ["mousedown", "mouseup", "click"]) clearButton.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
      await kit.sleep(250);
      cleared = !control.querySelector(".select__single-value, .select__multi-value");
    }
    return { chosen: null, matches: [], problem: cleared ? "cleared" : "unverified", attempted: pick.chosen, shows };
  }

  for (const captured of Array.from(form.querySelectorAll("input, textarea, select"))) {
    // The page can still redraw a question while the form is being filled: never touch a
    // dead element — re-fetch it live (Greenhouse form fields all have ids).
    let control = captured;
    if (!document.contains(control)) {
      if (!control.id) continue;
      control = document.getElementById(control.id);
      if (!control || !document.contains(control)) continue;
      form = kit.find("#application-form") || form;
      if (!document.contains(demographic)) demographic = kit.find("#demographic-section");
    }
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

    if (control.type === "checkbox" || control.type === "radio") {
      // Typing into one would look filled without ticking anything.
      leave(question, "a tick box on this form; tick it yourself");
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
      const pick = await selectReactOption(control, answer);
      if (pick.chosen) acceptChoice(question, 'chose "' + pick.chosen + '"');
      else if (pick.problem === "several") {
        leave(question, choiceMessage(answer, pick.matches, "in this dropdown"));
        notes.push('the answer "' + answer + '" fits several choices of "' + question.slice(0, 50) + '"');
      } else if (pick.problem === "cleared") {
        leave(question, 'couldn\'t confirm "' + pick.attempted + '" stayed selected; the dropdown was cleared — pick one yourself');
      } else if (pick.problem === "unverified") {
        leave(question, 'couldn\'t confirm the dropdown kept "' + pick.attempted + '"'
          + (pick.shows ? ' (it shows "' + pick.shows + '")' : "")
          + " and couldn't clear it — check this dropdown yourself");
        notes.push('couldn\'t verify the choice for "' + question.slice(0, 50) + '"');
      } else if (pick.problem === "menu") {
        leave(question, "couldn't open this dropdown's choice list; pick one yourself");
      } else {
        leave(question, choiceMessage(answer, pick.matches, "in this dropdown"));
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
  let items = kit.findAll("li.application-question");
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
  // The list is captured again once it has settled, so no element from before a redraw is used.
  items = kit.findAll("li.application-question");

  // Every question's label, collected up front so an answer line goes to exactly one question.
  formQuestions.length = 0;
  for (const item of items) {
    formQuestions.push(cleanQuestion(kit.text(item.querySelector(".application-label"))) || cleanQuestion(kit.text(item.querySelector("label"))));
  }

  for (const item of items) {
    const questionText = cleanQuestion(kit.text(item.querySelector(".application-label"))) || cleanQuestion(kit.text(item.querySelector("label")));
    if (!document.contains(item)) {
      // The page redrew this question while the form was being filled; the element in hand is dead.
      leave(questionText || "a question", "the page redrew this question while the form was being filled; fill it yourself");
      continue;
    }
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
      const pick = chooseOption(answer, choices);
      if (!pick.chosen) { leave(questionText, choiceMessage(answer, pick.matches, "in this dropdown")); continue; }
      const option = Array.from(select.options).find((candidate) => kit.text(candidate) === pick.chosen);
      setFieldValue(select, option.value);
      // The option the select itself reports selected has to be the chosen one.
      if (document.contains(select) && sameChoice(kit.text(select.options[select.selectedIndex]), pick.chosen)) acceptChoice(questionText, 'chose "' + pick.chosen + '"');
      else leave(questionText, "couldn't choose it; check this dropdown yourself");
      continue;
    }
    if (kind === "yes-no" || kind === "choice") {
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const labels = Array.from(radios).map((radio) => kit.text(radio.closest("label")));
      const pick = chooseOption(answer, labels);
      const radio = pick.chosen ? Array.from(radios).find((candidate) => kit.text(candidate.closest("label")) === pick.chosen) : null;
      if (!radio) { leave(questionText, choiceMessage(answer, pick.matches)); continue; }
      radio.click();
      if (radio.checked) acceptChoice(questionText, 'chose "' + pick.chosen + '"'); else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "choose any" || kind === "checkbox") {
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const wanted = answer.split(/\s*[;|]\s*|,\s*(?=[A-Z])/).map((part) => part.trim()).filter(Boolean);
      const labels = Array.from(checkboxes).map((checkbox) => kit.text(checkbox.closest("label")));
      // Every part of the answer must resolve to exactly one checkbox; if any part is
      // ambiguous or missing, the whole question is left for the user.
      const chosen = [];
      const problems = [];
      for (const part of wanted) {
        const pick = chooseOption(part, labels);
        if (pick.chosen) { if (!chosen.includes(pick.chosen)) chosen.push(pick.chosen); }
        else problems.push(choiceMessage(part, pick.matches));
      }
      if (problems.length) { leave(questionText, "couldn't match every part of \"" + answer + "\" (" + problems.join("; ") + "); tick them yourself"); continue; }
      let allStuck = true;
      for (const label of chosen) {
        const checkbox = Array.from(checkboxes).find((candidate) => kit.text(candidate.closest("label")) === label);
        if (!checkbox || !checkbox.closest("label")) { allStuck = false; continue; }
        checkbox.click();
        if (!checkbox.checked) allStuck = false;
      }
      if (allStuck && chosen.length) acceptChoice(questionText, "ticked " + chosen.map((label) => '"' + label + '"').join(", "));
      else leave(questionText, "couldn't tick all the choices given");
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
// Every question on an Ashby form: most are field entries, but radio and checkbox questions are
// groups of their own. If a question title belongs to none of them, this kit doesn't know that
// kind of question, and it says so instead of quietly skipping it.
const ASHBY_ENTRY = ".ashby-application-form-field-entry, .ashby-application-form-input-radio-group, .ashby-application-form-input-checkbox-group";
function ashbyEntries() {
  return kit.findAll(ASHBY_ENTRY).filter((entry) => !(entry.parentElement && entry.parentElement.closest(ASHBY_ENTRY)));
}
function ashbyUnknownQuestions() {
  return kit.findAll(".ashby-application-form-container .ashby-application-form-question-title")
    .filter((title) => !title.closest(ASHBY_ENTRY)).map((title) => cleanQuestion(kit.text(title)));
}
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
    const current = ashbyEntries().length;
    if (current > 0 && current === lastEntryCount) break;
    lastEntryCount = current;
    await kit.sleep(700);
  }

  // Every question's label, collected up front so an answer line goes to exactly one question.
  formQuestions.length = 0;
  for (const entry of ashbyEntries()) {
    formQuestions.push(cleanQuestion(kit.text(entry.querySelector(".ashby-application-form-question-title"))));
  }

  for (const question of ashbyUnknownQuestions()) leave(question, "a kind of question this kit can't fill; answer it yourself");
  for (const entry of ashbyEntries()) {
    const questionText = cleanQuestion(kit.text(entry.querySelector(".ashby-application-form-question-title")));
    if (!document.contains(entry)) {
      // The page redrew this question while the form was being filled; the element in hand is dead.
      leave(questionText || "a question", "the page redrew this question while the form was being filled; fill it yourself");
      continue;
    }
    const path = entry.getAttribute("data-field-path") || "";
    const required = Boolean(entry.querySelector('[required], [class*="required"]'));
    const input = entry.querySelector("input, textarea, select");
    if (!input && !entry.querySelector(".ashby-application-form-input-yesno, [class*=ashby-application-form-input-yesno]")) {
      continue;
    }

    const kind = entry.querySelector('input[type="file"], .ashby-application-form-input-file') ? "file"
      : entry.matches(".ashby-application-form-input-radio-group") ? "choice"
      : entry.matches(".ashby-application-form-input-checkbox-group") ? "choose any"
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
      const pick = chooseOption(answer, ["Yes", "No"]);
      const button = pick.chosen ? Array.from(entry.querySelectorAll("button")).find((candidate) => sameChoice(kit.text(candidate), pick.chosen)) : null;
      if (!button) {
        leave(questionText, pick.matches.length > 1 ? choiceMessage(answer, pick.matches) : 'answer "' + answer + '" isn\'t Yes or No');
        continue;
      }
      button.click();
      await kit.sleep(200);
      if (button.getAttribute("aria-pressed") === "true") acceptChoice(questionText, 'chose "' + pick.chosen + '"'); else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "dropdown") {
      const select = entry.querySelector("select");
      const choices = Array.from(select.options).map((option) => kit.text(option)).filter(Boolean);
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const pick = chooseOption(answer, choices);
      if (!pick.chosen) { leave(questionText, choiceMessage(answer, pick.matches, "in this dropdown")); continue; }
      const option = Array.from(select.options).find((candidate) => kit.text(candidate) === pick.chosen);
      setFieldValue(select, option.value);
      // The option the select itself reports selected has to be the chosen one.
      if (document.contains(select) && sameChoice(kit.text(select.options[select.selectedIndex]), pick.chosen)) acceptChoice(questionText, 'chose "' + pick.chosen + '"');
      else leave(questionText, "couldn't choose it; check this dropdown yourself");
      continue;
    }
    if (kind === "choice") {
      // A single-choice question drawn as a radio group; the whole option list is read from
      // the question's own labels before anything is picked.
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const labels = Array.from(entry.querySelectorAll(".ashby-application-form-input-radio-group-option-label"));
      const pick = chooseOption(answer, labels.map((label) => kit.text(label)));
      const labelElement = pick.chosen ? labels.find((label) => sameChoice(kit.text(label), pick.chosen)) : null;
      if (!labelElement) { leave(questionText, choiceMessage(answer, pick.matches)); continue; }
      const radio = document.getElementById(labelElement.getAttribute("for") || "");
      if (!radio || !entry.contains(radio)) { leave(questionText, 'couldn\'t find the "' + pick.chosen + '" option; pick one yourself'); continue; }
      radio.click();
      if (!radio.checked) labelElement.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, button: 0 }));
      await kit.sleep(150);
      if (radio.checked && document.contains(radio)) acceptChoice(questionText, 'chose "' + pick.chosen + '"');
      else leave(questionText, "couldn't choose it");
      continue;
    }
    if (kind === "choose any") {
      // A pick-any question drawn as a checkbox group; every part of the answer must resolve
      // to exactly one checkbox, or the whole question is left for the user.
      const answer = answerFor(questionText);
      if (!answer) { leave(questionText, (required ? "required" : "optional") + " question; no answer was given for it"); continue; }
      const wanted = answer.split(/\s*[;|]\s*|,\s*(?=[A-Z])/).map((part) => part.trim()).filter(Boolean);
      const labels = Array.from(entry.querySelectorAll(".ashby-application-form-input-checkbox-group-option-label"));
      const labelTexts = labels.map((label) => kit.text(label));
      const chosen = [];
      const problems = [];
      for (const part of wanted) {
        const pick = chooseOption(part, labelTexts);
        if (pick.chosen) { if (!chosen.includes(pick.chosen)) chosen.push(pick.chosen); }
        else problems.push(choiceMessage(part, pick.matches));
      }
      if (problems.length) { leave(questionText, "couldn't match every part of \"" + answer + "\" (" + problems.join("; ") + "); tick them yourself"); continue; }
      let allStuck = true;
      for (const chosenLabel of chosen) {
        const labelElement = labels.find((label) => kit.text(label) === chosenLabel);
        const checkbox = labelElement ? document.getElementById(labelElement.getAttribute("for") || "") : null;
        if (!checkbox || !entry.contains(checkbox)) { allStuck = false; continue; }
        checkbox.click();
        if (!checkbox.checked) allStuck = false;
      }
      if (allStuck && chosen.length) acceptChoice(questionText, "ticked " + chosen.map((label) => '"' + label + '"').join(", "));
      else leave(questionText, "couldn't tick all the choices given");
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
