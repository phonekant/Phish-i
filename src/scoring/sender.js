// A maximum for the shown score of company mail that Gmail confirms.
//
// The model is too sure about normal mail from companies: account alerts, receipts, order
// updates, offers and terms updates. In local checks a Microsoft sign-in alert scored 99, a PayPal
// receipt 99, a Chase fraud alert 87 and a Coinbase price alert 71.
// When Gmail confirms (DMARC pass) that an email comes from the domain in its From address,
// the shown score has a maximum:
//   29 ("Low risk") when you got mail from this address before, or the domain belongs to a
//      well-known brand or company. An attacker cannot pass DMARC for paypal.com or github.com.
//   64 ("Be careful") for other confirmed domains. An attacker can own a domain and pass DMARC
//      for it, so a new domain still gets a warning, but not "Danger".
// There is no maximum:
//   - for free email domains (anyone can get a gmail.com address);
//   - for invoices, payment requests, shared files and signature requests: scammers send these
//     through real PayPal, DocuSign, Google and Dropbox accounts, so the real domain proves nothing;
//   - when a sign shows a fake sender or a dangerous link or attachment, or Gmail marked spam.
//   64 instead of 29, for an address you got mail from before, when the email asks you to log in
//      or confirm account details. A hacked account (for example a university account) passes
//      DMARC, and asking for a login is what such an account is used for. Well-known brands keep
//      29: their real security alerts ask you to verify your account, and an attacker cannot pass
//      DMARC for their domains. On 200 real inbox emails, none of the 59 emails that the 29 maximum
//      lowered from "Danger" asked for a login, so this adds no warning there.
// Limit: a hacked known account that sends other phishing (for example a gift card request)
// still shows "Low risk". The popup always says when it lowered a score.

import { BRANDS, KNOWN_COMPANIES, FREE_MAIL, registrable } from "./domains.js";

export const KNOWN_SENDER_MAX = 29;
export const CONFIRMED_SENDER_MAX = 64;

const TRUSTED_DOMAINS = new Set([...Object.values(BRANDS).flat(), ...KNOWN_COMPANIES]);
// Brand top-level domains, for example applecard.apple: only the brand can register names under them.
const BRAND_TLDS = new Set(Object.keys(BRANDS));

// Signs that the confirmed domain does not explain: no maximum.
const FAKE_SIGNS = new Set([
  "displayNameBrandSpoof", "displayNameEmailMismatch", "lookalikeSender", "lookalikeLink",
  "ipLink", "punycodeLink", "atInUrl",
  "doubleExtension", "dangerousAttachment", "htmlAttachment", "macroAttachment", "gmailSpam",
]);
// Companies often send replies to a help desk and links through a mail tracker. For a known
// sender these are normal; for an unknown confirmed domain they remove the maximum.
const UNKNOWN_SENDER_SIGNS = new Set(["replyToMismatch", "linkTextMismatch"]);

// Mail that carries content from another person through a real platform.
const OTHER_PERSON_CONTENT =
  /\b(invoice|money request|requested \$|requests? \$|payment request|shared .{0,80}\bwith you|invited you|has shared|sent you (?:a|an) (?:document|file|folder|envelope)|docusign|review and sign|signature request)/i;

// email: parsed email (src/gmail/parse.js). priorMessages: Gmail's count of messages from this
// address, this email included (maximum 5). Returns the maximum, or null for no maximum.
export function senderMax(email, reasons, priorMessages) {
  const domain = email.from?.domain;
  // Gmail can name the parent domain: From mail@update.one.app gives "dmarc=pass header.from=one.app".
  // DMARC passes for update.one.app only when one.app allows it, so the parent domain also confirms it.
  const from = email.auth?.dmarcFrom;
  if (!domain || email.auth?.dmarc !== "pass" || !from || (domain !== from && !domain.endsWith(`.${from}`))) return null;
  const organisation = registrable(domain);
  if (FREE_MAIL.has(organisation) || reasons.some((reason) => FAKE_SIGNS.has(reason.id))) return null;
  if (OTHER_PERSON_CONTENT.test(`${email.from.name}\n${email.subject}`)) return null;
  if (TRUSTED_DOMAINS.has(organisation) || BRAND_TLDS.has(organisation.split(".").pop())) return KNOWN_SENDER_MAX;
  if (priorMessages >= 2) {
    return reasons.some((reason) => reason.id === "credentialRequest") ? CONFIRMED_SENDER_MAX : KNOWN_SENDER_MAX;
  }
  return reasons.some((reason) => UNKNOWN_SENDER_SIGNS.has(reason.id)) ? null : CONFIRMED_SENDER_MAX;
}
