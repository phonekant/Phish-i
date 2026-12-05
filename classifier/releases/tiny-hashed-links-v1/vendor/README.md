# Runtime files for the classifier

The extension loads these files directly, so nobody has to run `npm ci`.
They are exact copies from the npm packages in `../package-lock.json`.

| File | Package | Version | License |
|---|---|---|---|
| `onnxruntime-web/ort.wasm.min.mjs` | onnxruntime-web (`dist/`) | 1.31.1 | MIT |
| `onnxruntime-web/ort-wasm-simd-threaded.mjs` | onnxruntime-web (`dist/`) | 1.31.1 | MIT |
| `onnxruntime-web/ort-wasm-simd-threaded.wasm` | onnxruntime-web (`dist/`) | 1.31.1 | MIT |
| `tokenizers/tokenizers.mjs` | @huggingface/tokenizers (`dist/`) | 0.2.0 | Apache-2.0 |

The model uses only these four files. They were found from the requests that `check.html` makes.

## Update the files

Change the versions in `../package.json`, then run these commands in the package directory:

```bash
npm install
cp node_modules/onnxruntime-web/dist/{ort.wasm.min.mjs,ort-wasm-simd-threaded.mjs,ort-wasm-simd-threaded.wasm} vendor/onnxruntime-web/
cp node_modules/@huggingface/tokenizers/dist/tokenizers.mjs vendor/tokenizers/
```

Then run the browser check in `../README.md` and update `../checksums.json`.
