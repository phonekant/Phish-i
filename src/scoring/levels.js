// The three risk levels that the popup and the toolbar badge show for an email.
// The score is the classifier score from 1 to 100 (higher = more risk).
//
// The model is not changed. The team chose the cut-offs, and
// classifier/releases/tiny-hashed-links-v1/levels.json gives their measured rates:
//   careful starts at 30
//   danger  starts at 65, the saved model threshold, so the model warning does not change
// The splits are reused development data, not real inboxes, so real false-warning rates can be higher.
export const LEVELS = [
  { name: "low", label: "Low risk", to: 29, badge: "#7f8a52", mood: "happy" },
  { name: "careful", label: "Be careful", to: 64, badge: "#f8b026", mood: "wary" },
  { name: "danger", label: "Danger", to: 100, badge: "#a12521", mood: "alarmed" },
];

// The spam result is separate from the phishing score: an email is spam when Gmail put it in Spam.
// Spam is unwanted bulk mail. It is often not phishing, so it does not raise the phishing score.
// The model's own spam class was tested and not used: on real mail it marked 85 of 200 inbox
// emails as spam and found only 32 of 94 emails in the Spam folder (it cannot tell marketing in
// the Promotions tab from marketing in Spam).
export function spamOf(labelIds) {
  return labelIds.includes("SPAM") ? { gmail: true } : null;
}

export function levelOf(score) {
  return LEVELS.find((level) => score <= level.to) ?? LEVELS.at(-1);
}

export function websiteBadgeLevel(score) {
  if (!Number.isFinite(score) || score < 0 || score > 65) return null;
  return score < 29 ? LEVELS[0] : LEVELS[1];
}
