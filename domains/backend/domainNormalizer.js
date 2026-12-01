
import { skeleton } from "./unconfusables/index.mjs";

/*
 * Generate the UTS #39 skeleton of a domain.
 */

export function getSkeleton(domain) {

    if (!domain || typeof domain !== "string") {
        throw new Error("Invalid domain.");
    }

    return skeleton(domain.toLowerCase());
}
