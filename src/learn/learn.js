// The Learn page. Each topic explains one trick with an example email. In the extension, the popup
// saves the signs of the email that the user opened (src/learn/topics.js), and each topic shows
// the signs it explains. The design board (design/learn) has no extension storage, so it uses the example.
import { buildScene } from "../popup/scene.js";
import { LEARN_KEY } from "./topics.js";

// The sample email. All topics use it, so "Also in this email" works.
const SAMPLE = {
  name: "PayPal",
  address: "service@paypa1.com",
  realDomain: "paypal.com",
  linkText: "www.paypal.com/account",
  linkHref: "https://paypal.com.account-check.xyz/login",
};

// The topics. Each warning sign in score.js belongs to one topic (signals).
const TOPICS = [
  {
    id: "fake-name", icon: "t-name", title: "Fake sender names", short: "The name on an email can be any name.",
    signals: ["displayNameBrandSpoof", "displayNameEmailMismatch", "replyToMismatch"],
    h1: "The name on an email can be fake",
    reveal: "Show the real address",
    picture: () => `
      <div class="mailcard" data-peel>
        <div class="mail-from">
          <span class="avatar" aria-hidden="true">P</span>
          <span class="from-stack">
            <span class="under"><span class="addr-user">service@</span><mark class="owner">paypa1.com</mark></span>
            <span class="sticker">${SAMPLE.name}</span>
          </span>
          <span class="mail-time">9:41 AM</span>
        </div>
        <p class="mail-subject">Your account is on hold</p>
        <p class="mail-snippet">We could not confirm your payment details. Update them today to keep…</p>
      </div>
      <p class="caption" data-after>The name is <b>PayPal</b>. The part after the <b>@</b> shows the sender: <b>paypa1.com</b>, not paypal.com.</p>`,
    evidence: () => rows([
      ["Name on the email", SAMPLE.name, "plain"],
      ["Real address", SAMPLE.address, "fake", "paypa1.com"],
      ["PayPal uses", "…@paypal.com", "real", "paypal.com"],
    ]),
    tricks: [
      "They use the name of your bank, a shop, a delivery company or your manager.",
      "On a phone, Gmail usually shows only the name. It does not show the address.",
      "Some scammers put a real address in the name, for example “service@paypal.com”. Their own address comes after it.",
    ],
    steps: [
      ["Show the full address.", "On a computer, put the pointer on the name of the sender. On a phone, tap the name."],
      ["Read the part after the @.", "That part identifies the sender. A company uses its own name there, for example @paypal.com."],
      ["If you are not sure, do not reply to the email.", "Go to the website or the app of the company. Or, call a telephone number that you know."],
    ],
    tech: "Display name spoofing",
  },
  {
    id: "sender-check", icon: "t-check", title: "The sender check", short: "Gmail checks the address of the sender.",
    signals: ["dmarcFail", "spfFail", "spfSoftfail", "dkimFail", "noAuth"],
    h1: "The sender check does not show that a sender is honest",
    reveal: "Show what it does not check",
    picture: () => `
      <div class="checkcard" data-peel>
        <p class="check-title">Gmail's sender check for this email</p>
        <ul class="checks">
          <li class="ok"><svg width="24" height="24"><use href="#i-ok"/></svg><span>The email came from <b>paypa1.com</b>.</span></li>
          <li class="no" data-after><svg width="24" height="24"><use href="#i-alert"/></svg><span>It does <b>not</b> check that paypa1.com is PayPal.</span></li>
        </ul>
      </div>
      <p class="caption" data-after>The check is similar to a stamp from the post office. It shows where a letter came from. It does not show that the sender is honest.</p>`,
    evidence: () => rows([
      ["Sent from", "paypa1.com", "plain"],
      ["Sender check", "Passed", "real"],
      ["Is it PayPal?", "No. PayPal uses paypal.com.", "fake", "paypal.com"],
    ]) + `<p class="hint">The check passed because the scammer owns paypa1.com. Also read the address.</p>`,
    tricks: [
      "Some scammers put the address of a real company on the email. The check finds this. Gmail then usually moves the email to Spam.",
      "Some scammers buy a lookalike address and configure the check correctly. The check then passes.",
      "Some scammers send from a real account that they stole. The check passes because the account is real.",
    ],
    steps: [
      ["Open the sender details.", "In Gmail, click the small arrow next to “to me”. Read “mailed-by” and “signed-by”."],
      ["Compare that name with the name of the company.", "If it shows paypa1.com and not paypal.com, the email is not from PayPal. This is also true when the check passed."],
      ["Be careful when the check failed.", "A failed check means that the address can be false. Phish-i then shows a warning."],
    ],
    tech: "SPF, DKIM and DMARC",
  },
  {
    id: "lookalike", icon: "t-look", title: "Lookalike addresses", short: "It is easy to miss one changed letter.",
    signals: ["lookalikeSender", "lookalikeLink", "punycodeLink"],
    h1: "A lookalike address changes one small detail",
    reveal: "Look closer",
    picture: () => `
      <div class="lookalike" data-peel>
        <p class="big-domain" aria-label="paypa1.com">
          <span>paypa</span><span class="glyph"><span class="glyph-fake">1</span><span class="lens" aria-hidden="true"><span>1</span><small>one</small></span></span><span>.com</span>
        </p>
        <p class="caption" data-after>The letter before .com is the number <b>1</b>, not the letter <b>l</b>. A different person owns paypa1.com.</p>
      </div>
      <ul class="swaps" aria-label="Common lookalike tricks">
        <li><span class="swap-real">microsoft.com</span><span class="swap-fake">rnicrosoft.com</span><span class="swap-why">r and n look the same as m</span></li>
        <li><span class="swap-real">google.com</span><span class="swap-fake">g00gle.com</span><span class="swap-why">the number 0, not the letter o</span></li>
        <li><span class="swap-real">amazon.com</span><span class="swap-fake">amazon-billing.com</span><span class="swap-why">an added word</span></li>
        <li><span class="swap-real">apple.com</span><span class="swap-fake">аpple.com</span><span class="swap-why">a letter from a different alphabet</span></li>
      </ul>`,
    evidence: () => rows([
      ["Real website", SAMPLE.realDomain, "real", "l"],
      ["This email", "paypa1.com", "fake", "1"],
    ]) + `<p class="hint">The letter <b>l</b> changed to the number <b>1</b>.</p>`,
    tricks: [
      "They change one letter. For example, they use the number 1 for l, 0 for o, or rn for m.",
      "They add a word that looks official, for example -billing, -secure or -support.",
      "They use a letter from a different alphabet. This letter looks the same.",
    ],
    steps: [
      ["Read the address slowly, one letter at a time.", "Do not trust an address after a quick look. This is very important when the email tells you to do something."],
      ["Go to the website yourself.", "For banks and shops, use a bookmark or the app. Or, type the address."],
      ["Let Phish-i help you.", "Phish-i compares addresses with well-known websites. It tells you when an address is almost the same as a known address."],
    ],
    tech: "Typosquatting and homograph domains",
  },
  {
    id: "hidden-link", icon: "t-link", title: "Links that hide their destination", short: "A link can show one website and open a different website.",
    signals: ["linkTextMismatch", "atInUrl", "ipLink", "shortenerLink"],
    h1: "A link can show one website and open a different website",
    reveal: "Show where it goes",
    picture: () => `
      <div class="mailcard link-demo" data-peel>
        <p class="mail-body">Please confirm your details to keep your account open.</p>
        <span class="link-stack">
          <span class="under url-real">${anatomy(SAMPLE.linkHref)}</span>
          <span class="sticker sticker-link">${SAMPLE.linkText}</span>
        </span>
      </div>
      <div class="anatomy" data-after>
        <p class="caption">Read the address up to the first single <b>/</b>. The last part before it shows the owner of the website.</p>
        <ol class="anatomy-key">
          <li><span class="seg seg-decoy">paypal.com.</span> is only decoration. Any person can put it at the start.</li>
          <li><span class="seg seg-owner">account-check.xyz</span> is the owner. This is not PayPal.</li>
        </ol>
      </div>`,
    evidence: () => rows([
      ["Link text", SAMPLE.linkText, "plain"],
      ["Goes to", "paypal.com.account-check.xyz", "fake", "account-check.xyz"],
    ]),
    tricks: [
      "Buttons, for example “Verify now”, do not show their address.",
      "An address can start with a real name. For example, account-check.xyz owns paypal.com.account-check.xyz.",
      "Short links, for example bit.ly links, hide the full address.",
    ],
    steps: [
      ["Put the pointer on the link. Do not click.", "Chrome shows the real address in the bottom-left corner of the window.", "status"],
      ["Find the owner.", "Read up to the first single /. The last part before it is the owner."],
      ["If the owner is not the company, do not click the link.", "Type the address of the company in the address bar."],
    ],
    tech: "Link text mismatch",
  },
  {
    id: "pressure", icon: "t-clock", title: "Pressure and threats", short: "Scammers want you to act before you think.",
    signals: ["urgency", "threat"],
    h1: "Scammers want you to act before you think",
    reveal: "Mark the pressure",
    picture: () => `
      <div class="mailcard flagged" data-peel>
        <p class="mail-subject">Your account is on hold</p>
        <p class="mail-body">We could not confirm your payment details. Update them <mark class="flag" data-tag="Deadline">today</mark> to keep your account open. If you do not act, we will <mark class="flag" data-tag="Threat">close your account</mark> and <mark class="flag" data-tag="Fear">keep your balance</mark>.</p>
      </div>
      <p class="caption" data-after>Each marked part gives you a reason to act fast. A real company gives you time. You can check the problem in its app.</p>`,
    evidence: () => rows([["This email says", "Update them today", "fake", "today"]]),
    tricks: [
      "A short time limit, for example “today”, “in 24 hours” or “final notice”.",
      "A threat. For example, they will close your account, you must pay a fine, or the police will call you.",
      "A prize with a short time limit, for example “You won. Get it in the next hour.”",
    ],
    steps: [
      ["Stop when you feel pressure to act fast.", "This pressure is a warning sign. Close the email and wait one minute."],
      ["Check your account in the app or on the website of the company.", "If there is a real problem, the app or the website also shows it."],
      ["Speak to a different person.", "Show the email to a friend or a family member. Scammers do not want you to speak to other people."],
    ],
    tech: "Urgency and fear tactics",
  },
  {
    id: "asks", icon: "t-key", title: "Requests for passwords or money", short: "Real companies do not ask by email.",
    signals: ["credentialRequest", "moneyRequest"],
    h1: "Real companies do not ask for your password by email",
    reveal: "Show what the scammer gets",
    picture: () => `
      <div class="loginpage" data-peel>
        <div class="login-bar">https://paypal.com.<b>account-check.xyz</b>/login</div>
        <div class="login-body">
          <p class="login-brand">PayPal</p>
          <span class="field">you@example.com</span>
          <span class="field pw-stack">
            <span class="under">Summer2026!</span>
            <span class="sticker pw-dots">••••••••••••</span>
          </span>
          <span class="login-btn">Log in</span>
        </div>
      </div>
      <p class="caption" data-after>The dots hide your password from people near you. They do not hide it from the website. <b>account-check.xyz</b> owns this page. The scammer gets all the letters that you type.</p>`,
    evidence: () => rows([
      ["The email asks", "Update your payment details", "plain"],
      ["The button opens", "paypal.com.account-check.xyz", "fake", "account-check.xyz"],
    ]),
    tricks: [
      "They tell you to “confirm”, “verify” or “update” your account. Then they send you to a false sign-in page.",
      "They ask for the code that you got in a text message. With that code, they can sign in as you.",
      "They ask for money as gift cards, a bank transfer or crypto. They usually use the name of your manager or a friend.",
    ],
    steps: [
      ["Do not sign in from a link in an email.", "Open the app, or type the address. If the request is real, the app or the website also shows it."],
      ["Do not give a one-time code to a person.", "A real company does not ask you for the code that it sent to you."],
      ["Check each money request in a different way.", "Call the person on a telephone number that you know. Real companies do not ask you to pay with gift cards."],
    ],
    tech: "Credential phishing and business email compromise",
  },
  {
    id: "gifts", icon: "t-gift", title: "Free gifts and prizes", short: "The gift is the bait.",
    signals: [],
    h1: "A free gift can be the bait",
    reveal: "Show what they really want",
    picture: () => `
      <div class="mailcard" data-peel>
        <p class="mail-subject">You have been chosen: 3 months of Premium, free</p>
        <p class="mail-body">Only 12 offers are left today. 2,341 people claimed theirs this week.</p>
        <span class="from-stack gift-stack">
          <span class="under">Shipping fee: $1.95. Enter your <mark>card number</mark>.</span>
          <span class="sticker gift-btn">Claim your free gift</span>
        </span>
      </div>
      <p class="caption" data-after>The gift brings you to the page. The real request is your <b>card number</b> or your password.</p>`,
    evidence: () => `<p class="hint">Phish-i does not look for gift offers at this time. The picture above is an example.</p>`,
    tricks: [
      "A prize for a contest that you did not enter, for example a gift card, a phone or a lottery prize.",
      "A small fee for the prize, for example for delivery, tax or a “card check”. They keep the card number.",
      "Numbers that put pressure on you, for example “Only 12 left” or “2,341 people claimed this”.",
      "Money that they say they owe you, for example a refund or a lost package. To get it, you must give your bank details.",
    ],
    steps: [
      ["Ask yourself: did I enter a contest for this?", "If you did not enter a contest, you did not win it."],
      ["Start the offer yourself.", "Real companies also give free trials. Open the app of the company, or type its address. A real offer is also there."],
      ["Do not pay money to get a prize.", "A real prize does not ask for a fee, a tax or your card number."],
    ],
    tech: "Prize and reward scams",
  },
  {
    id: "attachments", icon: "t-file", title: "Dangerous attachments", short: "Some files are programs.",
    signals: ["doubleExtension", "dangerousAttachment", "macroAttachment", "htmlAttachment"],
    h1: "Some attachments are programs, not documents",
    reveal: "Show the full name",
    picture: () => `
      <div class="mailcard" data-peel>
        <p class="mail-body">Please see the invoice attached.</p>
        <div class="file-chip">
          <svg width="26" height="26"><use href="#t-file"/></svg>
          <span class="from-stack">
            <span class="under">Invoice_4821.pdf<mark>.html</mark></span>
            <span class="sticker">Invoice_4821.pdf</span>
          </span>
        </div>
      </div>
      <p class="caption" data-after>The real name ends in <b>.html</b>. This file is a web page, not a PDF. It opens a false sign-in page on your computer.</p>`,
    evidence: () => rows([["Attachments", "None", "real"]]) + `<p class="hint">This email has no attachments. The picture above is an example.</p>`,
    tricks: [
      "They add a second extension, for example Invoice.pdf.html. Some computers do not show the last extension.",
      "They send Word or Excel files that tell you to click “Enable content”. This starts hidden programs (macros).",
      "They put the file in a .zip file. Then the email check cannot examine the file.",
    ],
    steps: [
      ["Read the full file name.", "Look at the part after the last dot. Files that end in .html, .exe, .js, .iso or .zip are not documents."],
      ["Do not click “Enable content”.", "A real invoice or document does not need it."],
      ["If you did not expect the file, ask the sender.", "Write a new email or call the sender. Do not reply to this email."],
    ],
    tech: "Malicious attachments",
  },
  {
    id: "clues", icon: "t-clue", title: "Small clues", short: "New senders, “Dear Customer”, http links.",
    signals: ["firstTimeSender", "genericGreeting", "insecureLink", "gmailSpam"],
    h1: "Many small clues together are a warning sign",
    reveal: "Show the clues",
    picture: () => `
      <div class="mailcard flagged" data-peel>
        <p class="mail-body"><mark class="flag" data-tag="First email from this sender">billing@paypa1.com</mark></p>
        <p class="mail-body"><mark class="flag" data-tag="No name">Dear Customer,</mark></p>
        <p class="mail-body">Your statement is ready: <mark class="flag" data-tag="http, not https">http://statements-paypa1.com</mark></p>
      </div>
      <p class="caption" data-after>One clue alone is usual. Three clues together are a reason to stop. Then check the sender and the links.</p>`,
    evidence: () => `<p class="hint">Phish-i did not find these clues in the email that you opened. The picture above is an example.</p>`,
    tricks: [
      "Emails to many people cannot use your name. Thus they use “Dear Customer” or “Dear user”.",
      "An email with your name can also be phishing. Scammers find names, schools and managers online.",
      "A first email from a new address is usual from a shop. It is not usual from your bank.",
      "A link that starts with http:// is not private.",
      "The padlock and https:// only show that the connection is private. They do not show that the website is honest. False websites also have the padlock.",
      "Gmail put the email in Spam. Gmail examines millions of emails and is usually correct.",
    ],
    steps: [
      ["Count the clues.", "One clue is usual. Two or more clues are a reason to check the email carefully."],
      ["Look for the large signs.", "Read the address of the sender and the destination of each link. Refer to “Fake sender names” and “Links that hide their destination”."],
      ["Trust the Spam folder.", "If Gmail put an email in Spam, keep it there. Move it only if you know the sender."],
    ],
    tech: "Weak phishing indicators",
  },
  {
    id: "tracking", icon: "t-track", title: "Emails that track you", short: "A hidden image tells the sender that you opened the email.",
    signals: [],
    h1: "An email can tell the sender that you opened it",
    reveal: "Show the hidden image",
    picture: () => `
      <div class="mailcard pixel-demo" data-peel>
        <p class="mail-subject">Your weekly deals are here</p>
        <p class="mail-body">Save 20% on everything this weekend.</p>
        <p class="mail-body">See you soon!<span class="pixel" aria-label="A hidden image, 1 by 1 pixel"><span class="pixel-tag" data-after>1 × 1 pixel</span></span></p>
      </div>
      <div class="sender-learns" data-after>
        <p class="caption">When your email app shows the image, the sender gets this data:</p>
        <ul class="learns">
          <li><b>That you opened the email</b>, and when</li>
          <li><b>How many times</b> you opened it</li>
          <li><b>That your address is real</b> and a person reads it</li>
        </ul>
      </div>`,
    evidence: () => `<p class="hint">Phish-i does not look for tracker images in emails at this time. The picture above is an example.</p>`,
    tricks: [
      "Most shops and newsletters use tracker images. This is usual, and it is not phishing.",
      "Scammers use them to find real addresses. A real address then gets more scam emails.",
      "Gmail gets images through Google. Thus the sender does not see your location. The sender sees when you opened the email.",
    ],
    steps: [
      ["Stop automatic images.", "In Gmail, open Settings, then General. At “Images”, select “Ask before displaying external images”."],
      ["Show images only from senders that you trust.", "Gmail then shows a “Display images” link on each email."],
      ["Do not reply to a scam email.", "A reply tells the scammer that your address is real. Also, do not click “Unsubscribe” in a scam email. Report it as spam."],
    ],
    tech: "Email tracking pixels (web beacons)",
  },
];

// The signs of the email that the user opened, by topic. Without extension storage: the example email.
const FOUND = globalThis.chrome?.storage?.session
  ? (await chrome.storage.session.get(LEARN_KEY))[LEARN_KEY] ?? {}
  : null;
const IN_THIS_EMAIL = FOUND ? Object.keys(FOUND) : ["fake-name", "lookalike", "hidden-link", "asks", "pressure"];

const lesson = document.getElementById("lesson");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// An address split into its parts, the owner marked. Static sample data only.
function anatomy(href) {
  const m = href.match(/^(https?:\/\/)(paypal\.com\.)(account-check\.xyz)(\/.*)$/);
  return `<span class="seg seg-scheme">${m[1]}</span><span class="seg seg-decoy">${m[2]}</span><mark class="seg seg-owner">${m[3]}</mark><span class="seg seg-path">${m[4]}</span>`;
}

// Evidence rows in the block page's real-or-fake style. mark = the part to highlight.
function rows(list) {
  return `<div class="compare">${list.map(([tag, value, kind, mark]) => {
    const text = mark && value.includes(mark) ? esc(value).replace(esc(mark), `<mark>${esc(mark)}</mark>`) : esc(value);
    const icon = kind === "real" ? `<svg width="22" height="22"><use href="#i-ok"/></svg>` : kind === "fake" ? `<svg width="22" height="22"><use href="#i-alert"/></svg>` : "<span></span>";
    return `<div class="addr-row ${kind}"><span class="tag">${tag}</span><span class="domain">${text}</span>${icon}</div>`;
  }).join("")}</div>`;
}

function statusDemo() {
  return `<div class="status-demo" aria-hidden="true">
    <div class="status-page"><span class="status-btn">Update payment<svg class="pointer" width="16" height="20" viewBox="0 0 16 20"><path d="M1 1v15l4-4 3 6.5 2.6-1.2-3-6.3H13Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg></span></div>
    <div class="status-bar">https://paypal.com.<b>account-check.xyz</b>/login</div>
  </div>`;
}

function renderTopics() {
  lesson.innerHTML = `
    <div class="lesson-head">
      <div>
        <h1>How phishing emails trick people</h1>
      </div>
    </div>
    <ul class="topic-list">
      ${[...TOPICS].sort((a, b) => IN_THIS_EMAIL.includes(b.id) - IN_THIS_EMAIL.includes(a.id)).map((t) => `
        <li><a class="topic" href="#${t.id}">
          <svg width="26" height="26"><use href="#${t.icon}"/></svg>
          <span><b>${t.title}</b><small>${t.short}</small></span>
          ${IN_THIS_EMAIL.includes(t.id) ? '<span class="pill-found">In this email</span>' : ""}
          <svg class="chev" width="18" height="18"><use href="#i-arrow"/></svg>
        </a></li>`).join("")}
    </ul>`;
}

// The signs of the opened email for this topic. Escaped, because the evidence is text from the email.
function foundSigns(id) {
  if (!FOUND[id]) return `<p class="hint">Phish-i did not find this trick in the email that you opened. The picture above is an example.</p>`;
  return `<ul class="tricks">${FOUND[id].map(([noticed, evidence]) => `<li><b>${esc(noticed)}</b> ${esc(evidence)}</li>`).join("")}</ul>`;
}

function renderTopic(t) {
  const others = IN_THIS_EMAIL.filter((id) => id !== t.id).map((id) => TOPICS.find((x) => x.id === id));
  lesson.innerHTML = `
    <div class="lesson-head">
      <div>
        <h1>${t.h1}</h1>
      </div>
      <div class="stage tone-neutral"><div class="scene water" data-mood="curious" data-bait="mail"></div></div>
    </div>

    <section class="picture" aria-labelledby="pic-h">
      <h2 id="pic-h" class="visually-hidden">How the trick works</h2>
      <div class="picture-frame">${t.picture()}</div>
      <button class="btn btn-primary btn-lg reveal-btn" type="button" aria-pressed="false"><span>${t.reveal}</span></button>
    </section>

    <section class="block-sec">
      <h2>In the email that you opened</h2>
      ${FOUND ? foundSigns(t.id) : t.evidence()}
    </section>

    <section class="block-sec">
      <h2>How scammers use it</h2>
      <ul class="tricks">${t.tricks.map((x) => `<li>${x}</li>`).join("")}</ul>
    </section>

    <section class="block-sec">
      <h2>How to check it yourself</h2>
      <ol class="steps">${t.steps.map(([head, body, demo]) => `<li><b>${head}</b><span>${body}</span>${demo === "status" ? statusDemo() : ""}</li>`).join("")}</ol>
    </section>

    <p class="tech">Technical name: ${t.tech}</p>

    <footer class="lesson-foot">
      ${others.length ? `<p class="foot-title">Also in this email</p><div class="chips">${others.map((o) => `<a class="chip" href="#${o.id}">${o.title}</a>`).join("")}</div>` : ""}
    </footer>`;

  const scene = lesson.querySelector(".scene");
  buildScene(scene);
  const button = lesson.querySelector(".reveal-btn");
  const frame = lesson.querySelector(".picture-frame");
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(open));
    frame.classList.toggle("revealed", open);
    button.querySelector("span").textContent = open ? "Hide it again" : t.reveal;
    // The fish notices the hook once the trick is shown.
    scene.dataset.mood = open ? "wary" : "curious";
  });
}

function route() {
  const id = location.hash.slice(1) || "topics";
  const topic = TOPICS.find((t) => t.id === id);
  if (topic) renderTopic(topic); else renderTopics();
  document.title = `${topic ? topic.title : "How phishing emails trick people"} · Phish-i`;
  scrollTo(0, 0);
  lesson.focus({ preventScroll: true });
}
addEventListener("hashchange", route);
route();
