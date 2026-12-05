// What each email warning sign means, in plain words: what Phish-i noticed, why it matters, and
// one safe next step. Shared by the popup's "See why" and the Gmail banner, so they never give
// different advice. Rule-based: the text is fixed here, nothing is generated.
//
// A classic script (no import/export): the popup loads it with <script src>, the content scripts
// list it in manifest.json, and Node tests require() it. It sets globalThis.PhishiAdvice.
// The signal ids are the reason ids from src/scoring/score.js. The model score is not a signal.

(function (root) {
  "use strict";

  const NEXT = {
    links: "Do not click its links. Type the website address into the address bar yourself.",
    forged: "Do not trust the From address. Contact the company through its website or app.",
    check: "Check who sent it before you act on it.",
    attachment: "Do not open the attachment.",
  };
  const GENERAL = "Do not click its links or open attachments until you are sure who sent it.";
  // A model warning with no observed sign behind it.
  const NO_SIGNALS = "Phish-i did not notice a specific warning sign. The model's score comes from the email as a whole.";

  const SIGNALS = {
    // Sender verification
    dmarcFail: ["The sender's domain says it did not send this email.", "That is a strong sign the From address is forged.", NEXT.forged],
    spfFail: ["It came from a server the sender's domain does not allow.", "Forged emails often come from servers the real sender never uses.", NEXT.forged],
    spfSoftfail: ["The sending server is probably not allowed to send for this domain.", "On its own this is a weak sign, but forged emails often have it.", NEXT.check],
    dkimFail: ["Its digital signature does not match.", "The email may have been forged or changed on the way.", NEXT.forged],
    noAuth: ["It has no sender verification at all.", "Without it, anyone could have typed this From address.", NEXT.check],
    // Sender identity
    displayNameBrandSpoof: ["The sender's name uses a brand, but the address belongs to someone else.", "Scammers put a familiar name in front of an unrelated address.", NEXT.links],
    displayNameEmailMismatch: ["The sender's name shows a different email address from the real one.", "It makes the email look like it came from someone else.", "Reply only to an address you already know for that person."],
    lookalikeSender: ["The sender's domain imitates a well-known one.", "One changed letter is easy to miss.", NEXT.links],
    replyToMismatch: ["Replies would go to a different address from the sender's.", "Scammers can show a trusted sender and still get your answer.", "Do not reply. Write to the person at an address you already know."],
    firstTimeSender: ["This is the first email from this sender.", "New senders are normal, but scams usually come from addresses you have not seen.", "If it asks you for something, check with the sender another way."],
    // Links
    linkTextMismatch: ["A link shows one website but goes to another.", "It hides where you would really land.", NEXT.links],
    lookalikeLink: ["A link goes to a site that imitates a well-known one.", "Lookalike sites copy real pages to collect passwords.", NEXT.links],
    ipLink: ["A link goes to a number (an IP address) instead of a website name.", "Real companies link to their named websites.", NEXT.links],
    punycodeLink: ["A link uses characters that can look like normal letters.", "It can pass for a real website at a glance.", NEXT.links],
    atInUrl: ["A link hides its real destination after an @ sign.", "Browsers ignore everything before the @, so the part you read is a decoy.", NEXT.links],
    shortenerLink: ["A link is shortened.", "You cannot see where it goes before you click.", "Do not click it unless you trust the sender. Go to the website yourself."],
    insecureLink: ["A link is not encrypted (http).", "Others on the network could read what you enter there.", "Do not enter personal details on that page."],
    // Content
    credentialRequest: ["This email asks you to log in or confirm account details.", "Fake login pages keep the passwords typed into them.", "Do not enter your password from a link in this email. Go to the site yourself."],
    moneyRequest: ["This email asks for money or payment.", "Gift cards, wire transfers and crypto cannot be taken back.", "Before you pay, call or text the person on a number you already know."],
    urgency: ["This email pressures you to act quickly.", "Urgency can make people skip verification.", "Confirm the request through a contact or website you already know."],
    threat: ["This email threatens to close or lock your account.", "Fear makes people click before they check.", "Check your account by going to the website or app yourself, not through this email."],
    genericGreeting: ["It greets you as a generic customer, not by name.", "Companies you have accounts with usually know your name.", NEXT.check],
    // Attachments
    doubleExtension: ["An attachment pretends to be a document but is a program or web page.", "Opening it can install malware.", NEXT.attachment],
    dangerousAttachment: ["An attachment can run programs on your computer.", "Opening it can install malware.", NEXT.attachment],
    macroAttachment: ["An attachment is an Office file with macros.", "Macros can install malware when you turn them on.", "Do not open the attachment or turn on its macros."],
    htmlAttachment: ["An attachment is a web page.", "These often show fake login forms.", NEXT.attachment],
    // Other
    gmailSpam: ["Gmail marked this email as spam.", "Gmail's filters have seen messages like it.", GENERAL],
  };

  // The single next step when only one fits (the banner, and the popup without signals): the most
  // harmful action first, then the strongest signal's own step.
  const PRIORITY = ["doubleExtension", "dangerousAttachment", "macroAttachment", "htmlAttachment", "credentialRequest", "moneyRequest",
    "lookalikeLink", "linkTextMismatch", "lookalikeSender", "displayNameBrandSpoof"];

  // Categories whose detail names something concrete (a domain, an address, a file name).
  const CONCRETE = new Set(["sender", "links", "attachments"]);
  const MAX_DETAIL = 120;
  const shorten = (text) => (text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1).trimEnd()}…` : text);

  const isSignal = (reason) => reason && reason.category !== "model" && reason.id !== "classifier";

  /** What Phish-i noticed, why it matters and one next step, for one reason from score.js. */
  function explain(reason) {
    const known = SIGNALS[reason.id];
    return {
      id: reason.id,
      noticed: known ? known[0] : reason.title,
      why: known ? known[1] : reason.detail || "",
      next: known ? known[2] : GENERAL,
      // The concrete evidence, e.g. "A link shows "paypal.com" but actually goes to paypa1.co".
      evidence: known && CONCRETE.has(reason.category) && reason.detail ? shorten(reason.detail) : null,
    };
  }

  /** The observed signals (never the model score), strongest first, explained. */
  function signalsOf(reasons) {
    return (reasons || []).filter(isSignal).map(explain);
  }

  /** One safe next step for a set of signals ({ id }). */
  function nextStep(signals) {
    const ids = new Set((signals || []).map((s) => s.id));
    const first = PRIORITY.find((id) => ids.has(id));
    if (first) return SIGNALS[first][2];
    const top = (signals || [])[0];
    return top && SIGNALS[top.id] ? SIGNALS[top.id][2] : GENERAL;
  }

  const api = { SIGNALS, GENERAL, NO_SIGNALS, explain, signalsOf, nextStep };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PhishiAdvice = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
