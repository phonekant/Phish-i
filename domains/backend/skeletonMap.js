import { getTrustedDomains } from "./trustedDomains.js";

export async function generateSkeletonMap() {

    const trustedDomains = await getTrustedDomains();

    const skeletonMap = new Map();

    for (const domain of trustedDomains) {

        // Generate the UTS #39 skeleton here

        // Associate the skeleton with the original domain
    }

    return skeletonMap;
}