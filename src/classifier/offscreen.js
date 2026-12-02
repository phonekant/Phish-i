import {loadClassifier} from '../../classifier/releases/tiny-hashed-links-v1/classifier.mjs';

let loading;
let queue = Promise.resolve();
function getClassifier() {
  if (!loading) loading = loadClassifier().catch(error => { loading = null; throw error; });
  return loading;
}

chrome.runtime.onMessage.addListener((message,sender,sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.target !== 'classifier-offscreen' || message.type !== 'phishi:classifyLocal') return false;
  // Serialize inference so several rendered Gmail messages cannot create an unbounded set of concurrent model runs.
  const result = queue.then(async () => (await getClassifier()).classify(message.email));
  queue = result.catch(() => {});
  result.then(data => sendResponse({ok:true,data}),error => sendResponse({ok:false,error:error.message}));
  return true;
});
