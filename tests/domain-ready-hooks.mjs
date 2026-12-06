// Node module hook for scripts/smoke-sw.mjs only: serves src/config.js with DOMAIN_DETECTION_READY
// as a variable the test can flip (globalThis.__phishiSetDomainDetectionReady), so both flag states
// run against the real domains/background.js. It starts at the committed value. The committed file
// is not touched, and nothing in the extension can flip the flag.
const LINE = /^export const DOMAIN_DETECTION_READY = (true|false);$/m;

export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (!url.endsWith("/src/config.js")) return result;
  const source = String(result.source);
  const committed = source.match(LINE);
  if (!committed) throw new Error("src/config.js must set DOMAIN_DETECTION_READY to true or false");
  return {
    ...result,
    source: source.replace(LINE,
      `export let DOMAIN_DETECTION_READY = ${committed[1]};\n` +
      "globalThis.__phishiSetDomainDetectionReady = (ready) => { DOMAIN_DETECTION_READY = ready; };"),
  };
}
