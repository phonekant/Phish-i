# Running the domain tests

Install Node.js from [nodejs.org](https://nodejs.org/en/download/) before running the tests. After installation, open a terminal at the repository root and run:

```sh
node --test domains/tests/detector.test.js
```

To run every test file and print only the total number of tests, passes, and failures, run:

```sh
node --test --test-reporter=tap domains/tests/*.test.js 2>&1 | grep -E '^# (tests|pass|fail) '
```
