// Presses Submit once on the application form in front, and only when the form looks complete:
// a real form is open, every required question has an answer, the name and email are filled,
// no CAPTCHA challenge is showing, and the submit button is enabled. Refuses with a clear
// reason otherwise. Never presses anything twice.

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

function cleanQuestion(text) {
  return (text || "").replace(/\s+/g, " ").replace(/\s*[✱*]\s*$/, "").trim();
}

// A CAPTCHA challenge that is actually showing: its frame is from a challenge service and is
// visible and sized (the invisible widgets stay visibility:hidden until a challenge opens).
function captchaShowing() {
  for (const frame of kit.findAll("iframe")) {
    const source = frame.getAttribute("src") || "";
    if (!/recaptcha|hcaptcha|turnstile|challenges\.cloudflare/i.test(source)) continue;
    const style = window.getComputedStyle(frame);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
    const box = frame.getBoundingClientRect();
    if (box.width > 60 && box.height > 60) return true;
  }
  return false;
}

// The page's visible error text, if the site is complaining after a press.
function visibleErrors() {
  const texts = [];
  for (const element of kit.findAll('[class*="error" i], [role="alert"], [aria-live="assertive"]')) {
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    const text = kit.text(element);
    if (text && text.length > 3 && !texts.includes(text)) texts.push(text);
  }
  return texts.slice(0, 5);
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

let missingRequired = [];
let nameFilled = false;
let emailFilled = false;
let submitButton = null;
let formMarker = null;

if (system === "greenhouse") {
  const form = kit.find("#application-form");
  if (!form) {
    if (kit.find("tr.job-post")) throw new Error("No application form is open: this is the board, not a form. Open the job posting, fill its form with fill-application, and run submit-application again.");
    throw new Error("No application form is open on this page. Open the posting (a Greenhouse posting page holds its form), fill it with fill-application, and run again.");
  }
  formMarker = "#application-form";
  const demographic = kit.find("#demographic-section");
  // The form draws some fields after the document loads; two reads of the field count, a
  // moment apart, must agree before the form is judged complete.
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

  for (const control of form.querySelectorAll("input, textarea, select")) {
    if (control.type === "hidden" || String(control.className || "").includes("requiredInput")) continue;
    if ((control.id || "").startsWith("iti-")) continue;
    const rawLabel = labelFor(control);
    const labelText = cleanQuestion(rawLabel);
    const required = isRequired(control, rawLabel);
    const insideDemographic = demographic && demographic.contains(control);

    let hasValue = false;
    if (control.type === "file") {
      hasValue = Boolean(control.files && control.files.length);
    } else if (control.getAttribute("role") === "combobox") {
      const selectControl = control.closest(".select__control");
      hasValue = Boolean(selectControl && selectControl.querySelector(".select__single-value, .select__multi-value"));
      if (!hasValue && control.value) hasValue = true;
    } else if (control.type === "checkbox" || control.type === "radio") {
      hasValue = Boolean(control.checked);
    } else if (control.tagName === "SELECT") {
      hasValue = Boolean(control.value);
    } else {
      hasValue = Boolean((control.value || "").trim());
    }

    if (control.id === "first_name" || control.id === "last_name") nameFilled = nameFilled || hasValue;
    if (control.id === "email") emailFilled = emailFilled || hasValue;

    if (required && !hasValue && !insideDemographic) {
      const label = control.type === "file" ? (control.id === "resume" ? "Resume (file upload)" : control.id === "cover_letter" ? "Cover letter (file upload)" : (labelText || "file upload")) : labelText || control.id || "a required field";
      if (!missingRequired.includes(label)) missingRequired.push(label);
    }
  }
  submitButton = Array.from(form.querySelectorAll('button[type="submit"], button')).find((button) => /submit/i.test(kit.text(button)));
} else if (system === "lever") {
  const form = kit.find("#application-form");
  const items = kit.findAll("li.application-question");
  if (!form || !items.length) {
    if (kit.find(".posting-headline")) throw new Error("No application form is open: this is the posting, not the form. Open the posting's apply page (its address with /apply at the end), fill it with fill-application, and run submit-application again.");
    throw new Error("No application form is open on this page. Open the posting's apply page, fill it with fill-application, and run again.");
  }
  formMarker = "#application-form";

  // Two reads of the question count, a moment apart, must agree before the form is judged complete.
  let lastItemCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = kit.findAll("li.application-question").length;
    if (current > 0 && current === lastItemCount) break;
    lastItemCount = current;
    await kit.sleep(700);
  }

  for (const item of items) {
    const questionText = cleanQuestion(kit.text(item.querySelector(".application-label"))) || cleanQuestion(kit.text(item.querySelector("label")));
    const required = /✱/.test(kit.text(item));
    if (!required) continue;
    const select = item.querySelector("select");
    const textarea = item.querySelector("textarea");
    const radios = item.querySelectorAll('input[type="radio"]');
    const checkboxes = item.querySelectorAll('input[type="checkbox"]');
    const textInput = item.querySelector('input:not([type="radio"]):not([type="checkbox"]):not([type="file"])');
    const fileItem = Boolean(item.querySelector('a[class*="resume-upload"], input[type="file"]')) || /^resume\/cv/i.test(questionText);

    let hasValue = false;
    let label = questionText;
    if (fileItem) {
      const fileInput = kit.find("#resume-upload-input");
      hasValue = Boolean(fileInput && fileInput.files && fileInput.files.length);
      label = questionText + " (file upload)";
    } else if (select) {
      hasValue = Boolean(select.value && kit.text(select.options[select.selectedIndex]) && !/^(select|choose|click here|please select)/i.test(kit.text(select.options[select.selectedIndex])));
    } else if (radios.length) {
      hasValue = Array.from(radios).some((radio) => radio.checked);
    } else if (checkboxes.length) {
      hasValue = Array.from(checkboxes).some((checkbox) => checkbox.checked);
    } else if (textarea) {
      hasValue = Boolean((textarea.value || "").trim());
    } else if (textInput) {
      hasValue = Boolean((textInput.value || "").trim());
      if (textInput.name === "name") nameFilled = hasValue;
      if (textInput.name === "email") emailFilled = hasValue;
    }
    if (!hasValue) missingRequired.push(label || "a required question");
  }
  submitButton = Array.from(form.querySelectorAll("button")).find((button) => /submit/i.test(kit.text(button)));
} else {
  let appeared = true;
  try {
    await kit.waitFor(".ashby-application-form-container", 15000);
  } catch (notThere) {
    appeared = false;
  }
  const container = kit.find(".ashby-application-form-container");
  if (!container || !appeared) {
    if (kit.find("div.ashby-job-posting-description")) throw new Error("No application form is open: this is the posting, not the form. Open the posting's Application page (its address with /application at the end), fill it with fill-application, and run submit-application again.");
    throw new Error("No application form is open on this page. Open the posting's Application page, fill it with fill-application, and run again.");
  }
  await kit.waitFor("div.ashby-application-form-field-entry", 10000);
  formMarker = ".ashby-application-form-container";

  // Two reads of the question count, a moment apart, must agree before the form is judged complete.
  let lastEntryCount = -1;
  for (let tries = 0; tries < 12 && kit.timeLeft() > 8000; tries += 1) {
    const current = ashbyEntries().length;
    if (current > 0 && current === lastEntryCount) break;
    lastEntryCount = current;
    await kit.sleep(700);
  }

  const unknown = ashbyUnknownQuestions();
  if (unknown.length) throw new Error("The form has questions this kit can't check: " + unknown.join("; ") + ". Nothing was sent: the user should review the form and press Submit themselves.");
  for (const entry of ashbyEntries()) {
    const questionText = cleanQuestion(kit.text(entry.querySelector(".ashby-application-form-question-title")));
    const path = entry.getAttribute("data-field-path") || "";
    const required = Boolean(entry.querySelector('[required], [class*="required"]'));
    if (!required) continue;
    const input = entry.querySelector("input, textarea, select");
    let hasValue = false;
    let label = questionText;
    if (entry.querySelector('input[type="file"], .ashby-application-form-input-file')) {
      const fileInput = entry.querySelector('input[type="file"]');
      hasValue = Boolean(fileInput && fileInput.files && fileInput.files.length);
      label = questionText + " (file upload)";
    } else if (entry.querySelector('.ashby-application-form-input-yesno, [class*=ashby-application-form-input-yesno]')) {
      hasValue = Array.from(entry.querySelectorAll("button")).some((button) => button.getAttribute("aria-pressed") === "true");
    } else if (input && (input.type === "radio" || input.type === "checkbox")) {
      // A radio or checkbox has a value even when it isn't ticked: only a ticked one is an answer.
      hasValue = Array.from(entry.querySelectorAll('input[type="radio"], input[type="checkbox"]')).some((choice) => choice.checked);
    } else if (input && input.tagName === "SELECT") {
      hasValue = Boolean(input.value);
    } else if (input) {
      hasValue = Boolean((input.value || "").trim());
      if (/_systemfield_name/.test(path)) nameFilled = hasValue;
      if (/_systemfield_email/.test(path)) emailFilled = hasValue;
    }
    if (!hasValue) missingRequired.push(label || "a required question");
  }
  submitButton = Array.from(kit.findAll("button")).find((button) => /submit application/i.test(kit.text(button)));
}

if (!submitButton) throw new Error("No application form is open: the Submit button isn't on this page. Open the form (read-job-posting returns its address as applyLink), fill it with fill-application, and run again.");
if (missingRequired.length) {
  const listed = missingRequired.slice(0, 8).join("; ") + (missingRequired.length > 8 ? "; and " + (missingRequired.length - 8) + " more" : "");
  throw new Error(
    "The form isn't ready to send: these required questions are still empty: " + listed +
      ". Run fill-application with answers for them (a résumé upload and self-identification or legal questions have to be done by the user), then run submit-application again."
  );
}
if (!nameFilled && !emailFilled) {
  throw new Error("No filled form is open: the name and email are empty. Run fill-application first, then submit-application.");
}
if (captchaShowing()) {
  throw new Error("The site is showing a CAPTCHA challenge. The user has to solve it themselves (the kit never touches CAPTCHAs); once it's solved, run submit-application again.");
}
if (submitButton.disabled || submitButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The site hasn't enabled its Submit button yet: something on the form is still incomplete. Check the form for what it's asking for.");
}

// Press Submit once, then watch briefly for the site's answer. A page that starts moving on is
// the site's own confirmation flow; return before it goes.
let pageMoving = false;
window.addEventListener("pagehide", () => { pageMoving = true; });
const startedAt = location.href;
submitButton.click();

for (let step = 0; step < 20 && kit.timeLeft() > 2000; step += 1) {
  await kit.sleep(300);
  if (pageMoving || location.href !== startedAt || !kit.find(formMarker)) {
    return {
      submitted: true,
      confirmation: "",
      note: "the site moved on after Submit — usually its confirmation page; check the page or the user's email for the confirmation",
    };
  }
  if (captchaShowing()) {
    return {
      submitted: false,
      confirmation: "",
      note: "the site is showing a CAPTCHA challenge; the user must solve it themselves, then the form can be sent",
    };
  }
  const errors = visibleErrors();
  if (errors.length) {
    return { submitted: false, confirmation: "", note: "the site showed: " + errors.join(" / ") };
  }
}
return {
  submitted: false,
  confirmation: "",
  note: "Submit was pressed once, but the site hasn't shown a confirmation yet — look at the page before doing anything else",
};
