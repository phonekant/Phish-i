import {loadClassifier} from './classifier.mjs';

window.checkClassifier = async () => {
  const classifier = await loadClassifier();
  try {
    const fixtures = await (await fetch('./synthetic-checks.json')).json();
    const cases = [];
    for (const fixture of fixtures) {
      const actual = await classifier.classify(fixture);
      cases.push({id:fixture.id,expected:fixture.expected,actual,
        passed:actual.score===fixture.expected.score && Math.abs(actual.odds-fixture.expected.odds)<0.002});
    }
    return {modelId:classifier.modelId,checkpointSha256:classifier.checkpointSha256,
      passed:cases.every(item=>item.passed),cases};
  } finally {
    await classifier.dispose();
  }
};
