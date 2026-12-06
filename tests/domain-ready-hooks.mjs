// Node module hook for scripts/smoke-sw.mjs only: serves src/config.js with DOMAIN_DETECTION_READY
// as a variable the test can flip (globalThis.__phishiSetDomainDetectionReady), so both flag states
// run against the real domains/background.js. The committed file is not touched, and nothing in the
// extension can flip the flag. Fails if the committed line is not exactly the expected one.
const LINE = "export const DOMAIN_DETECTION_READY = false;";

export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (!url.endsWith("/src/config.js")) return result;
  const source = String(result.source);
  if (!source.includes(LINE)) throw new Error(`src/config.js must contain "${LINE}"`);
  return {
    ...result,
    source: source.replace(LINE,
      "export let DOMAIN_DETECTION_READY = false;\n" +
      "globalThis.__phishiSetDomainDetectionReady = (ready) => { DOMAIN_DETECTION_READY = ready; };"),
  };
}
