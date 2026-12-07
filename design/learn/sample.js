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
