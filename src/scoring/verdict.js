// Phish-i email verdict: Phone's classifier is the primary phishing detector.
//
// The classifier (classifier/releases/tiny-hashed-links-v1) scores the WHOLE email (sender,
// subject, body text, plus link, Reply-To and attachment evidence) and returns:
//   score      integer 1-100, higher = higher phishing risk (a rescaling of the model's log-odds)
//   threshold  65, the model's saved warning threshold (assets/manifest.json)
//   warning    score >= threshold   (runtime.mjs)
// The score is NOT a calibrated probability, so the UI shows "score/100" and the warning only.
//
// Eddy's rule-based risk index (scoring/score.js) is kept unchanged for comparison. It is
// computed without any classifier input and is never combined with the model's result.

import { scoreEmail } from "./score.js";

export const MODEL_LABELS = {
  warning: "Phishing warning from the model",
  clear: "No phishing warning from the model",
  unavailable: "Model unavailable: no verdict for this email",
};

/**
 * The model verdict, using the classifier's own threshold and rule (score >= threshold).
 * @param {{score:number, threshold:number, modelId?:string}|null|undefined} classifier
 */
export function emailVerdict(classifier) {
  if (!classifier || !Number.isFinite(classifier.score) || !Number.isFinite(classifier.threshold)) {
    return { available: false, label: MODEL_LABELS.unavailable };
  }
  const warning = classifier.score >= classifier.threshold;
  return {
    available: true,
    score: classifier.score,
    threshold: classifier.threshold,
    warning,
    modelId: classifier.modelId ?? null,
    label: warning ? MODEL_LABELS.warning : MODEL_LABELS.clear,
  };
}

/**
 * Builds the analysis stored for the popup: the model verdict, plus the separate rules-only
 * comparison. The rules score never depends on whether the classifier ran.
 */
export function buildAnalysis(email, { priorMessagesFromSender, classifier = null, classifierError = null } = {}) {
  const rules = scoreEmail(email, { priorMessagesFromSender });
  return {
    model: emailVerdict(classifier),
    classifierError: classifier ? null : classifierError,
    rules,
  };
}
