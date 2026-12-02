import {prepareEvidence, prepareBaselineLinks} from './evidence.mjs';

export async function loadClassifier() {
  // HTML parsing needs an extension document. Inference runs in a dedicated worker to keep that document responsive.
  if (typeof DOMParser === 'undefined') throw new Error('Load the classifier from an extension document, not the service worker.');
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), {type:'module'});
  const pending = new Map();
  let nextId = 0;
  let disposed = false;
  worker.onmessage = ({data}) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data.result);
  };
  const stop = error => {
    disposed = true;
    worker.terminate();
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  worker.onerror = event => stop(new Error(event.message || 'Classifier worker failed'));
  const request = (type, values={}) => {
    if (disposed) return Promise.reject(new Error('Classifier has been disposed'));
    return new Promise((resolve,reject) => {
      const id = ++nextId;
      pending.set(id,{resolve,reject});
      worker.postMessage({id,type,...values});
    });
  };
  let manifest;
  try {
    manifest = await request('load',{base:new URL('./assets/',import.meta.url).href});
  } catch (error) {
    stop(error);
    throw error;
  }
  return {
    modelId:'tiny-hashed-links-v1',
    checkpointSha256:manifest.source_sha256,
    threshold:manifest.threshold,
    async classify(email) {
      const row = {sender:String(email.sender || ''),subject:String(email.subject || ''),body:String(email.body || '')};
      const metadata = email.metadata || {};
      const context = prepareEvidence(row,metadata,manifest.evidence_format);
      const prepared = prepareBaselineLinks(context,metadata,manifest.baseline_url_view);
      const result = await request('score',{row:prepared});
      return {...result,probability:1/(1+Math.exp(-result.odds)),threshold:manifest.threshold,modelId:'tiny-hashed-links-v1'};
    },
    async dispose() {
      try { await request('dispose'); }
      finally { stop(new Error('Classifier has been disposed')); }
    }
  };
}
