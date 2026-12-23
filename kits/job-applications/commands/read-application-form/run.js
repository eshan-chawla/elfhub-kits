// Reads the application form in front of it: every question, its type, whether it's required,
// the choices it offers, and what it's for. Greenhouse dropdowns (react-select) only show their
// choices when opened, so each is opened, read, and closed again, one at a time.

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

const SELF_IDENTIFICATION = /(gender|race|racial|ethnic|ethnicity|veteran|disability|disabled|sexual orientation|transgender|lgbtq|hispanic|latino|deaf|blind|pronouns|self[- ]?identif|demographic|equal (employment )?opportunity|\beeo\b)/i;
const LEGAL_DECLARATION = /(acknowledg|by submitting|i consent|consent to|my consent|i agree|agree to|i have read|certif|declaration|double[- ]?check|accuracy of (the|all|my)|privacy (policy|notice)|terms (of|and)|gdpr|data processing|marketing (emails|communications|messages)|future (job )?opportunit)/i;
const LINKS = /(linkedin|github|portfolio|website|twitter|x handle|blog|personal (site|url)|other url)/i;
const RESUME = /resume|\bcv\b/i;
const COVER_LETTER = /cover[ _-]?letter/i;
const CONTACT = /^(first name|last name|full name|legal name|name)\b|e-?mail|\bphone\b|mobile|telephone|^country$|location|\bcity\b|where do you (live|plan|work)/i;

function purposeFor(questionText, kind) {
  if (kind === "file") return RESUME.test(questionText) ? "resume" : COVER_LETTER.test(questionText) ? "cover-letter" : "other";
  if (SELF_IDENTIFICATION.test(questionText)) return "self-identification";
  if (LEGAL_DECLARATION.test(questionText)) return "legal-declaration";
  if (LINKS.test(questionText)) return "links";
  if (CONTACT.test(questionText)) return "contact";
  return "screening";
}

function cleanQuestion(text) {
  return (text || "").replace(/\s+/g, " ").replace(/\s*[✱*]\s*$/, "").trim();
}

const notes = [];
const questions = [];
let company = "";
let jobTitle = "";

async function greenhouseQuestions() {
  const form = kit.find("#application-form");
  if (!form) {
    if (kit.find("tr.job-post")) {
      throw new Error("This is the board, not an application form. Open a job posting (list-open-roles returns each role's link); its form is on the posting page.");
    }
    throw new Error("No application form is on this page. Open the job posting (a Greenhouse posting page holds its own application form) and run again.");
  }
  await kit.waitFor("#first_name, input[name=first_name]", 10000);
  // The form's dropdown behaviour is attached a moment after the document loads; wait for it.
  while (document.readyState !== "complete" && kit.timeLeft() > 20000) await kit.sleep(200);
  await kit.sleep(500);
  // The form draws some fields after the document loads; two reads of the field count, a
  // moment apart, must agree before the questions are read.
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
  company = (document.title || "").match(/\bat\s+(.+)$/)?.[1]?.trim() || "";
  jobTitle = kit.text(kit.find("h1"));

  const demographic = kit.find("#demographic-section");
  const handled = new Set();

  // A Greenhouse dropdown (react-select): open it with a press on its control, read the
  // choices, then close it by moving focus away. Returns null when the choices didn't come.
  async function dropdownChoices(combobox) {
    if (!combobox) return null;
    const control = combobox.closest(".select__control") || combobox.parentElement;
    const press = (type) => control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
    const menuId = "react-select-" + (combobox.id || "") + "-listbox";
    let menu = null;
    // A press before the form's scripts are ready does nothing; press once more if nothing opened.
    for (let attempt = 0; attempt < 2 && !menu; attempt += 1) {
      press("mousedown");
      press("mouseup");
      press("click");
      for (let tries = 0; tries < 15 && kit.timeLeft() > 2000; tries += 1) {
        await kit.sleep(140);
        menu = document.getElementById(menuId);
        if (menu && menu.querySelectorAll("[role=option]").length) break;
        menu = null;
      }
    }
    if (!menu) {
      combobox.blur();
      return null;
    }
    const choices = kit.findAll("[role=option]").filter((option) => menu.contains(option)).map((option) => kit.text(option));
    combobox.blur(); // close what this opened
    return choices;
  }

  function addQuestion(labelText, kind, required, element, options, forcedPurpose) {
    const question = cleanQuestion(labelText);
    if (!question && !element) return;
    questions.push({
      question: question || "(a field without a label)",
      type: kind,
      required: Boolean(required),
      options: options || [],
      purpose: forcedPurpose || purposeFor(question, kind),
    });
  }

  function labelFor(control) {
    const byFor = control.id ? form.querySelector('label[for="' + control.id + '"]') : null;
    if (byFor) return kit.text(byFor);
    const byAria = control.getAttribute("aria-label");
    if (byAria) return byAria;
    const labelledBy = (control.getAttribute("aria-labelledby") || "").split(" ");
    for (const id of labelledBy) {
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

  const dropdowns = [];

  for (const control of form.querySelectorAll("input, textarea, select")) {
    if (control.type === "hidden" || String(control.className || "").includes("requiredInput")) continue;
    if ((control.id || "").startsWith("iti-")) continue; // the phone widget's own internals
    if (handled.has(control)) continue;
    const insideDemographic = demographic && demographic.contains(control);
    const labelText = labelFor(control);

    if (control.type === "file") {
      handled.add(control);
      const named = control.id || control.name || labelText || "file";
      addQuestion(RESUME.test(named) ? "Resume" : COVER_LETTER.test(named) ? "Cover letter" : labelText || "Attachment", "file", isRequired(control, labelText), control);
      continue;
    }
    if (control.getAttribute("role") === "combobox") {
      handled.add(control);
      const kind = /location \(city\)|candidate-location/i.test(control.id + " " + labelText) ? "autocomplete (loads options as you type)" : "dropdown";
      addQuestion(labelText, kind, isRequired(control, labelText), control, [], insideDemographic ? "self-identification" : undefined);
      if (kind === "dropdown") dropdowns.push({ question: questions[questions.length - 1], control });
      continue;
    }
    if (control.tagName === "TEXTAREA") {
      handled.add(control);
      addQuestion(labelText, "long text", isRequired(control, labelText), control);
      continue;
    }
    if (control.type === "checkbox" || control.type === "radio") {
      handled.add(control);
      addQuestion(labelText, control.type === "radio" ? "choice" : "checkbox", isRequired(control, labelText), control);
      continue;
    }
    if (control.tagName === "SELECT") {
      handled.add(control);
      addQuestion(labelText, "dropdown", isRequired(control, labelText), control, Array.from(control.options).map((option) => kit.text(option)).filter(Boolean));
      continue;
    }
    if (control.type === "text" || control.type === "email" || control.type === "tel") {
      handled.add(control);
      addQuestion(labelText, "text", isRequired(control, labelText), control);
    }
  }

  // The voluntary self-identification block is its own section; mark everything in it.
  if (demographic) {
    for (const control of form.querySelectorAll("input, textarea, select")) {
      if (!demographic.contains(control)) continue;
      const labelText = cleanQuestion(labelFor(control));
      const question = questions.find((candidate) => candidate.question === labelText);
      if (question) question.purpose = "self-identification";
    }
  }

  // Read the choices of each dropdown by opening it (one at a time, human pace).
  let opened = 0;
  for (const { question, control } of dropdowns) {
    if (opened >= 40 || kit.timeLeft() < 5000) {
      notes.push("some dropdowns' choices weren't read (too many, or out of time)");
      break;
    }
    opened += 1;
    const choices = await dropdownChoices(control);
    if (choices === null) {
      question.options = [];
      notes.push('the choices of "' + question.question.slice(0, 60) + '" didn\'t load; open the dropdown to see them');
    } else {
      question.options = choices;
    }
    await kit.sleep(250);
  }

  return { system, company, jobTitle };
}

async function leverQuestions() {
  const form = kit.find("#application-form");
  const items = kit.findAll("li.application-question");
  if (!form || !items.length) {
    if (kit.find(".posting-headline")) {
      const applyLink = kit.findAll('a[href$="/apply"]').map((link) => new URL(link.getAttribute("href"), location.origin).href)[0];
      throw new Error("This is the posting, not the application form. Open the posting's apply page" + (applyLink ? " (" + applyLink + ")" : " (the posting's address with /apply at the end)") + " and run again.");
    }
    throw new Error("No application form is on this page. Open the posting's apply page (read-job-posting returns it as applyLink) and run again.");
  }
  company = kit.find("img[alt]") ? kit.find("img[alt]").getAttribute("alt").replace(/\s+logo$/i, "").trim() : (document.title || "").split(" - ")[0].trim();
  jobTitle = kit.text(kit.find("h2"));

  // Two reads of the question count, a moment apart, must agree before the questions are read.
  let lastItemCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = kit.findAll("li.application-question").length;
    if (current > 0 && current === lastItemCount) break;
    lastItemCount = current;
    await kit.sleep(700);
  }

  for (const item of items) {
    const questionText =
      cleanQuestion(kit.text(item.querySelector(".application-label"))) || cleanQuestion(kit.text(item.querySelector("label")));
    let kind = "text";
    let options = [];
    let required = /✱/.test(kit.text(item));

    const hasFileField = Boolean(item.querySelector('a[class*="resume-upload"], input[type="file"]')) || /^resume\/cv/i.test(questionText);
    const select = item.querySelector("select");
    const textarea = item.querySelector("textarea");
    const radios = item.querySelectorAll('input[type="radio"]');
    const checkboxes = item.querySelectorAll('input[type="checkbox"]');
    const textInput = item.querySelector('input:not([type="radio"]):not([type="checkbox"]):not([type="file"])');

    if (hasFileField) {
      kind = "file";
    } else if (select) {
      kind = "dropdown";
      options = Array.from(select.options).map((option) => kit.text(option)).filter((text) => text && !/^(select|choose|click here|please select)/i.test(text));
    } else if (textarea) {
      kind = "long text";
    } else if (radios.length) {
      const labels = Array.from(radios).map((radio) => kit.text(radio.closest("label")));
      kind = labels.length === 2 && labels.every((label) => /^yes$|^no$/i.test(label.trim())) ? "yes-no" : "choice";
      options = labels;
    } else if (checkboxes.length) {
      kind = checkboxes.length > 1 ? "choose any" : "checkbox";
      options = Array.from(checkboxes).map((checkbox) => kit.text(checkbox.closest("label")));
    } else if (textInput) {
      kind = textInput.id === "location-input" ? "autocomplete (loads options as you type)" : "text";
    }
    if (textInput) required = required || Boolean(textInput.required);
    if (textarea) required = required || Boolean(textarea.required);
    if (select) required = required || Boolean(select.required);

    if (!questionText) continue; // the second half of a two-column question shares its input's name
    if (options.length > 50) {
      questions.push({
        question: questionText,
        type: kind,
        required,
        options: options.slice(0, 50),
        purpose: purposeFor(questionText, kind),
      });
      questions[questions.length - 1].options.push("… and " + (options.length - 50) + " more choices");
      notes.push('"' + questionText.slice(0, 50) + '" offers ' + options.length + " choices; only the first 50 are listed");
    } else {
      questions.push({ question: questionText, type: kind, required, options, purpose: purposeFor(questionText, kind) });
    }
  }
  return { system, company, jobTitle };
}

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
async function ashbyQuestions() {
  // Ashby draws the form in the browser; wait for it to appear.
  let appeared = true;
  try {
    await kit.waitFor(".ashby-application-form-container", 15000);
  } catch (notThere) {
    appeared = false;
  }
  const container = kit.find(".ashby-application-form-container");
  if (!container || !appeared) {
    if (kit.find("div.ashby-job-posting-description")) {
      const applyLink = kit.findAll('a[href$="/application"]').map((link) => new URL(link.getAttribute("href"), location.origin).href)[0];
      throw new Error("This is the posting, not the application form. Open the posting's Application page" + (applyLink ? " (" + applyLink + ")" : "") + " and run again.");
    }
    throw new Error("No application form is on this page. Open the posting's Application page (read-job-posting returns it as applyLink) and run again.");
  }
  await kit.waitFor("div.ashby-application-form-field-entry", 10000);
  // Two reads of the question count, a moment apart, must agree before the questions are read.
  let lastEntryCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = ashbyEntries().length;
    if (current > 0 && current === lastEntryCount) break;
    lastEntryCount = current;
    await kit.sleep(700);
  }
  company = (document.title || "").match(/@\s+(.+)$/)?.[1]?.trim() || "";
  jobTitle = kit.text(kit.find("h1"));

  for (const entry of ashbyEntries()) {
    const questionText = cleanQuestion(kit.text(entry.querySelector(".ashby-application-form-question-title")));
    const path = entry.getAttribute("data-field-path") || "";
    const input = entry.querySelector("input, textarea, select");
    const required = Boolean(entry.querySelector('[required], [class*="required"]'));

    let kind = "text";
    let options = [];
    if (entry.matches(".ashby-application-form-input-radio-group, .ashby-application-form-input-checkbox-group")) {
      kind = entry.matches(".ashby-application-form-input-radio-group") ? "choice" : "choose any";
      options = Array.from(entry.querySelectorAll('input[type="radio"], input[type="checkbox"]'))
        .map((choice) => kit.text((choice.labels && choice.labels[0]) || choice.closest("label"))).filter(Boolean);
    } else if (entry.querySelector('input[type="file"], .ashby-application-form-input-file')) {
      kind = "file";
    } else if (entry.querySelector("select")) {
      kind = "dropdown";
      options = Array.from(entry.querySelectorAll("select option")).map((option) => kit.text(option)).filter(Boolean);
    } else if (entry.querySelector("textarea, .ashby-application-form-input-textarea")) {
      kind = "long text";
    } else if (entry.querySelector('.ashby-application-form-input-yesno, [class*="ashby-application-form-input-yesno"]')) {
      kind = "yes-no";
      options = Array.from(entry.querySelectorAll('button, [role="option"]')).map((choice) => kit.text(choice)).filter(Boolean);
    } else if (entry.querySelectorAll('input[type="checkbox"]').length > 1) {
      kind = "choose any";
      options = Array.from(entry.querySelectorAll('label, [class*="option"]')).map((label) => kit.text(label)).filter(Boolean);
    } else if (entry.querySelector('.ashby-application-form-input-autocomplete, [class*="autocomplete"]') || /_systemfield_location/.test(path)) {
      kind = "autocomplete (loads options as you type)";
    } else if (entry.querySelector('input[type="checkbox"]')) {
      kind = "checkbox";
    }
    const purpose = /_systemfield_(name|email|phone|location)/.test(path)
      ? "contact"
      : /_systemfield_resume/.test(path)
        ? "resume"
        : purposeFor(questionText, kind);
    questions.push({ question: questionText, type: kind, required, options, purpose });
  }
  const unknown = ashbyUnknownQuestions();
  if (unknown.length) notes.push("the form also has questions of a kind this kit can't read: " + unknown.join("; "));
  return { system, company, jobTitle };
}

let context;
if (system === "greenhouse") context = await greenhouseQuestions();
else if (system === "lever") context = await leverQuestions();
else context = await ashbyQuestions();

if (!questions.length) throw new Error("The form's questions didn't appear. Reload the page and run again.");

const result = {
  system: context.system,
  company: context.company,
  jobTitle: context.jobTitle,
  count: questions.length,
  questions,
};
if (notes.length) result.note = [...new Set(notes)].join("; ");
return result;
