// The Learn page (src/learn/learn.html) has one topic for each kind of trick.
// The popup links each warning sign to its topic.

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

// The signs of the email in the popup, by topic: { [topic]: [[sign, evidence], ...] }.
// The popup saves them in chrome.storage.session, so the email text is never in the URL.
export const LEARN_KEY = "phishiLearnEmail";
