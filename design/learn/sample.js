// One sample phishing email for the design mock, in the shape that src/gmail/module.js saves.
// The reasons use the ids, titles and details of src/scoring/score.js.
export const SAMPLE_REASONS = [
  { id: "lookalikeSender", category: "sender", title: "Sender domain imitates paypal.com", detail: "paypa1.com looks like paypal.com but is a different domain.", weight: 0.45 },
  { id: "displayNameBrandSpoof", category: "sender", title: "Pretends to be PayPal", detail: "The sender name says \"PayPal\" but the email actually comes from paypa1.com.", weight: 0.4 },
  { id: "linkTextMismatch", category: "links", title: "Link text hides the real destination", detail: "A link shows \"www.paypal.com\" but actually goes to paypal.com.account-check.xyz.", weight: 0.4 },
  { id: "credentialRequest", category: "content", title: "Asks you to log in or confirm account details", detail: "Legitimate companies rarely ask you to confirm passwords or account details through an email link.", weight: 0.25 },
  { id: "urgency", category: "content", title: "Pressures you to act fast", detail: "Scammers create urgency so you act before thinking.", weight: 0.15 },
];

export const SAMPLE_RESULT = {
  requestedId: "sample", messageId: "sample", threadId: "sample",
  from: { name: "PayPal", address: "service@paypa1.com", domain: "paypa1.com" },
  subject: "Your account is on hold",
  parsed: { auth: { spf: "pass", dkim: "pass", dmarc: "pass", dkimDomain: "paypa1.com", dmarcFrom: "paypa1.com" }, links: 2, attachments: 0, replyTo: null },
  score: 93, level: "danger", label: "Very likely phishing", reasons: SAMPLE_REASONS, trust: [],
  classifier: { probability: 0.96, score: 96 },
  risk: { score: 96, modelScore: 96, capped: false, level: "danger", source: "model", domain: "paypa1.com" },
  analyzedAt: Date.now(),
};

// Each warning sign (reason id) belongs to one Learn topic: [page anchor, link text].
export const TOPIC_OF = {
  displayNameBrandSpoof: ["fake-name", "How fake sender names work"],
  displayNameEmailMismatch: ["fake-name", "How fake sender names work"],
  replyToMismatch: ["fake-name", "How fake sender names work"],
  dmarcFail: ["sender-check", "How the sender check works"],
  spfFail: ["sender-check", "How the sender check works"],
  spfSoftfail: ["sender-check", "How the sender check works"],
  dkimFail: ["sender-check", "How the sender check works"],
  noAuth: ["sender-check", "How the sender check works"],
  lookalikeSender: ["lookalike", "How lookalike addresses work"],
  lookalikeLink: ["lookalike", "How lookalike addresses work"],
  punycodeLink: ["lookalike", "How lookalike addresses work"],
  linkTextMismatch: ["hidden-link", "How hidden links work"],
  atInUrl: ["hidden-link", "How hidden links work"],
  ipLink: ["hidden-link", "How hidden links work"],
  shortenerLink: ["hidden-link", "How hidden links work"],
  urgency: ["pressure", "How pressure tricks work"],
  threat: ["pressure", "How pressure tricks work"],
  credentialRequest: ["asks", "Why emails ask for passwords"],
  moneyRequest: ["asks", "Why emails ask for money"],
  doubleExtension: ["attachments", "How dangerous attachments work"],
  dangerousAttachment: ["attachments", "How dangerous attachments work"],
  macroAttachment: ["attachments", "How dangerous attachments work"],
  htmlAttachment: ["attachments", "How dangerous attachments work"],
  firstTimeSender: ["clues", "About small clues"],
  genericGreeting: ["clues", "About small clues"],
  insecureLink: ["clues", "About small clues"],
  gmailSpam: ["clues", "About small clues"],
};

// The reason id of a shown sign, found from its text in src/shared/advice.js.
export function idOfNoticed(text, advice) {
  return Object.keys(advice.SIGNALS).find((id) => advice.SIGNALS[id][0] === text.trim()) ?? null;
}
