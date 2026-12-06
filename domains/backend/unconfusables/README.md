# unconfusables (vendored)

`domains/backend/domainNormalizer.js` imports `skeleton` from `./unconfusables/dist/index.mjs`.
Chrome extensions can't load npm packages, so the published runtime files are committed here unchanged.

| | |
|---|---|
| Package | [`unconfusables`](https://www.npmjs.com/package/unconfusables) (MIT, By Sages) |
| Version | `0.1.2` (latest on npm when added; `0.0.1` has no `skeleton` export, and `0.1.0`–`0.1.2` give the same results in `domains/tests`) |
| Source | https://registry.npmjs.org/unconfusables/-/unconfusables-0.1.2.tgz |
| Tarball integrity | `sha512-5AS8oQSTjC+XvacdIN8hDg9YHCkGvp/KIUST1sSpGh7g1UQtqvQngGDSYwyCS8Ehk+xpqGXekqqo6eiHfRt23g==` |
| Repository | https://github.com/bysages/typography |

Files copied byte-for-byte from the tarball's `package/dist/`:

| File | SHA-256 |
|---|---|
| `dist/index.mjs` (entry point) | `8895130c8ff2ce2b47c0fedc52fd9f1d210e98145dee207f4f0d24fc4c8a2601` |
| `dist/identifier-status-dsh3xWfy.mjs` (imported by `index.mjs`; imports nothing) | `ab0af7dd149b195c114da4042b1b158c319c3b3de88e99d5c6b53b7319672048` |

`LICENSE` is the package's MIT licence (the same text in every published version).
The type declarations and `dist/script.mjs` are not used by the extension and are not copied.

To update: download the new tarball, replace both files (and any new file `index.mjs` imports), update this table, and run `npm run test:domains` and `node scripts/check-imports.mjs`.

Note: the root `.gitignore` ignores `/dist/` (the store zip output), not every `dist/` folder, so this one is tracked.
