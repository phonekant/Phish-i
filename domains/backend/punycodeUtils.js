/*
 * Small RFC 3492 Punycode decoder.
 * Chrome's URL.hostname returns IDN labels in ASCII/Punycode form.
 * This converts xn-- labels back to Unicode before UTS #39 skeletonization.
 */

const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;
const DELIMITER = "-";

function adapt(delta, numPoints, firstTime) {
    let value = firstTime ? Math.floor(delta / DAMP) : Math.floor(delta / 2);
    value += Math.floor(value / numPoints);

    let k = 0;
    const limit = Math.floor(((BASE - T_MIN) * T_MAX) / 2);

    while (value > limit) {
        value = Math.floor(value / (BASE - T_MIN));
        k += BASE;
    }

    return k + Math.floor(((BASE - T_MIN + 1) * value) / (value + SKEW));
}

function digitToBasic(codePoint) {
    if (codePoint >= 48 && codePoint <= 57) return codePoint - 22;
    if (codePoint >= 65 && codePoint <= 90) return codePoint - 65;
    if (codePoint >= 97 && codePoint <= 122) return codePoint - 97;
    return BASE;
}

function decodePayload(input) {
    let n = INITIAL_N;
    let i = 0;
    let bias = INITIAL_BIAS;
    const output = [];

    const delimiter = input.lastIndexOf(DELIMITER);
    let index = 0;

    if (delimiter >= 0) {
        for (let j = 0; j < delimiter; j++) {
            const code = input.charCodeAt(j);
            if (code >= 0x80) throw new Error("Invalid Punycode basic code point.");
            output.push(code);
        }
        index = delimiter + 1;
    }

    while (index < input.length) {
        const oldI = i;
        let weight = 1;

        for (let k = BASE; ; k += BASE) {
            if (index >= input.length) throw new Error("Truncated Punycode label.");

            const digit = digitToBasic(input.charCodeAt(index++));
            if (digit >= BASE) throw new Error("Invalid Punycode digit.");

            i += digit * weight;
            const threshold = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;

            if (digit < threshold) break;

            const baseMinusThreshold = BASE - threshold;
            weight *= baseMinusThreshold;
            if (!Number.isSafeInteger(weight) || !Number.isSafeInteger(i)) {
                throw new Error("Punycode label is too large.");
            }
        }

        const points = output.length + 1;
        bias = adapt(i - oldI, points, oldI === 0);
        n += Math.floor(i / points);
        i %= points;

        if (n > 0x10FFFF || (n >= 0xD800 && n <= 0xDFFF)) {
            throw new Error("Invalid Punycode code point.");
        }

        output.splice(i, 0, n);
        i++;
    }

    return String.fromCodePoint(...output);
}

export function decodePunycodeLabel(label) {
    if (typeof label !== "string") throw new TypeError("Label must be a string.");
    if (!label.toLowerCase().startsWith("xn--")) return label;
    const payload = label.slice(4);
    if (!payload) throw new Error("Empty Punycode label.");
    return decodePayload(payload);
}

export function decodePunycodeDomain(hostname) {
    if (typeof hostname !== "string" || !hostname) {
        throw new TypeError("Hostname must be a non-empty string.");
    }

    return hostname
        .split(".")
        .map((label) => decodePunycodeLabel(label))
        .join(".");
}