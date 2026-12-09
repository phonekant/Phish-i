import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAuthResults } from "../src/gmail/parse.js";
import { senderMax, KNOWN_SENDER_MAX, CONFIRMED_SENDER_MAX } from "../src/scoring/sender.js";
import { scoreEmail } from "../src/scoring/score.js";

const GMAIL = (from, dmarc = "pass") =>
  `mx.google.com; dkim=pass header.i=@${from}; spf=pass smtp.mailfrom=bounce@${from}; dmarc=${dmarc} (p=REJECT sp=REJECT dis=NONE) header.from=${from}`;

const email = ({ from, auth = [GMAIL(from.split("@")[1])], name = "", text = "Your order has shipped.", links = [], attachments = [] }) => {
  const domain = from.split("@")[1];
  return {
    from: { name, address: from, domain }, replyTo: null, auth: parseAuthResults(auth, []),
    subject: "Update", text, html: "", links, attachments, labelIds: ["INBOX"],
  };
};
const maxFor = (e, prior = 1) => senderMax(e, scoreEmail(e, { priorMessagesFromSender: prior }).reasons, prior);

test("only Gmail's own Authentication-Results header is read", () => {
  const forged = "mx.google.com; dmarc=pass header.from=paypal.com";
  // Gmail's header is first; a header the sender wrote is lower in the message.
  const auth = parseAuthResults([GMAIL("paypal-help.xyz", "fail"), forged], []);
  assert.equal(auth.dmarc, "fail");
  assert.equal(auth.dmarcFrom, "");
  assert.equal(parseAuthResults(["evil.example; dmarc=pass header.from=paypal.com"], []).dmarc, "none");
  assert.equal(parseAuthResults([GMAIL("info.coinbase.com")], []).dmarcFrom, "info.coinbase.com");
});

test("company mail confirmed by Gmail is not shown as phishing", () => {
  // Official domain of a well-known brand: low, also for the first email.
  assert.equal(maxFor(email({ from: "service@paypal.com", name: "PayPal", text: "Receipt for your payment. Log in to PayPal to report it." })), KNOWN_SENDER_MAX);
  assert.equal(maxFor(email({ from: "no-reply@info.coinbase.com", name: "Coinbase", text: "Bitcoin is down 8%. Trade now." })), KNOWN_SENDER_MAX);
  // Other company: low when you got mail from this address before, else at most "Be careful".
  assert.equal(maxFor(email({ from: "peacock@email.peacocktv.com", name: "Peacock", text: "We are updating our Terms of Use." })), KNOWN_SENDER_MAX);
  // Other company: low when you got mail from this address before, else at most "Be careful".
  const shop = email({ from: "orders@smallshop.example", name: "Small Shop", text: "Your order has shipped." });
  assert.equal(maxFor(shop, 4), KNOWN_SENDER_MAX);
  assert.equal(maxFor(shop, 1), CONFIRMED_SENDER_MAX);
});

test("Gmail names the parent domain of the From address: still confirmed", () => {
  // OnePay: From mail@update.one.app, Gmail: "dmarc=pass (p=QUARANTINE ...) header.from=one.app".
  const onePay = email({ from: "mail@update.one.app", name: "OnePay", auth: [GMAIL("one.app")],
    text: "Banking through OnePay just got even better.", links: [{ href: "http://ablink.update.one.app/ls/click", text: "Learn more" }] });
  assert.equal(maxFor(onePay, 5), KNOWN_SENDER_MAX);
  assert.equal(maxFor(onePay, 1), CONFIRMED_SENDER_MAX);
  // A different domain that only ends with the same letters is not confirmed.
  assert.equal(maxFor(email({ from: "mail@fakeone.app", auth: [GMAIL("one.app")] }), 5), null);
});

test("no maximum without Gmail's confirmation or with a sign of a fake", () => {
  // DMARC failed, or passed for a different domain than the From address.
  assert.equal(maxFor(email({ from: "service@paypal.com", auth: [GMAIL("paypal.com", "fail")] })), null);
  assert.equal(maxFor(email({ from: "service@paypal.com", auth: [GMAIL("mailer.example")] })), null);
  // Anyone can get a free email address that passes DMARC.
  assert.equal(maxFor(email({ from: "paypal.support@gmail.com" }), 5), null);
  // The name says PayPal, the confirmed domain is not PayPal's.
  assert.equal(maxFor(email({ from: "billing@paypal-help.xyz", name: "PayPal Billing" })), null);
  // A link shows one address and goes to another.
  assert.equal(maxFor(email({ from: "orders@shop.example", links: [{ href: "https://evil.example/login", text: "shop.example" }] })), null);
  // A dangerous attachment.
  assert.equal(maxFor(email({ from: "orders@shop.example", attachments: [{ filename: "invoice.pdf.exe" }] })), null);
});

test("real company alerts are not shown as phishing", () => {
  const alert = (from, name, text) => maxFor(email({ from, name, text }));
  assert.equal(alert("account-security-noreply@accountprotection.microsoft.com", "Microsoft account team", "Unusual sign-in activity. Review recent activity."), KNOWN_SENDER_MAX);
  assert.equal(alert("no.reply.alerts@chase.com", "Chase", "We noticed a transaction that may be fraud."), KNOWN_SENDER_MAX);
  assert.equal(alert("noreply@github.com", "GitHub", "A new personal access token was added to your account."), KNOWN_SENDER_MAX);
  assert.equal(alert("capitalone@notification.capitalone.com", "Capital One", "Your password was changed."), KNOWN_SENDER_MAX);
  // A regional Amazon domain is Amazon, not a lookalike.
  assert.equal(alert("bestellbestaetigung@amazon.de", "Amazon.de", "Thank you for your order."), KNOWN_SENDER_MAX);
  // Known companies often send replies to a help desk.
  const uber = email({ from: "noreply@uber.com", name: "Uber Receipts" });
  uber.replyTo = { name: "", address: "support@uber.zendesk.com", domain: "uber.zendesk.com" };
  assert.equal(maxFor(uber), KNOWN_SENDER_MAX);
});

test("no maximum for mail that carries another person's content through a real platform", () => {
  const paypalInvoice = email({ from: "service@paypal.com", name: "PayPal", text: "Call 1-800-555-0100 if you did not make this purchase." });
  paypalInvoice.subject = "You've got a new invoice from Geek Support";
  assert.equal(maxFor(paypalInvoice), null);
  const docusign = email({ from: "dse_na4@docusign.net", name: "Accounts Payable via Docusign" });
  docusign.subject = "Please review and sign: Payment.pdf";
  assert.equal(maxFor(docusign), null);
});

test("a brand top-level domain is the brand's own domain", () => {
  // Apple Card mail comes from post.applecard.apple. Only Apple can register names under .apple.
  const real = email({ from: "no_reply@post.applecard.apple", name: "Apple Card Support", text: "Your Apple Card payment is due tomorrow." });
  assert.equal(scoreEmail(real, { priorMessagesFromSender: 1 }).reasons.some((r) => r.id === "displayNameBrandSpoof"), false);
  assert.equal(maxFor(real), KNOWN_SENDER_MAX);
  // The brand name in the domain, but not as the top-level domain, is still a fake name.
  const fake = email({ from: "no_reply@applecard-support.com", name: "Apple Card Support" });
  assert.equal(scoreEmail(fake, { priorMessagesFromSender: 1 }).reasons.some((r) => r.id === "displayNameBrandSpoof"), true);
});

test("a known address that asks for a login keeps the 'Be careful' maximum; a well-known brand does not", () => {
  const login = "Your mailbox is full. Verify your account password here to keep your email.";
  const colleague = email({ from: "it-help@school.example", name: "IT Help Desk", text: login });
  assert.equal(maxFor(colleague, 4), CONFIRMED_SENDER_MAX);
  assert.equal(maxFor(email({ from: "it-help@school.example", text: "Lunch on Friday?" }), 4), KNOWN_SENDER_MAX);
  assert.equal(maxFor(email({ from: "account-security-noreply@accountprotection.microsoft.com", name: "Microsoft", text: login }), 4), KNOWN_SENDER_MAX);
});
