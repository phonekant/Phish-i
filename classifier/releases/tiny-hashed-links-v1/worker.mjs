import {Classifier} from './runtime.mjs';

let classifier;
self.onmessage = async ({data}) => {
  try {
    let result;
    if (data.type === 'load') {
      classifier = await Classifier.load(data.base);
      result = classifier.manifest;
    } else if (data.type === 'score') {
      result = await classifier.score(data.row);
    } else if (data.type === 'dispose') {
      await classifier.dispose();
      result = true;
    } else {
      throw new Error('Unknown classifier request');
    }
    self.postMessage({id:data.id, result});
  } catch (error) {
    self.postMessage({id:data.id, error:String(error.message || error)});
  }
};
