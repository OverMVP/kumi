import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { isSecret } from "./native";
import {
    attributeName,
    installSecure,
    secureFrame,
    setAttribute,
    type SecureFrame,
    type SecureInstallation,
    type SecureOptions,
} from "./secure-transaction";

export interface SecureAttribute {
    readonly name: string;
    readonly value: string | number | boolean;
}

/** Install a temporary, owned set of attributes. Never overwrite another addon's later edits on release. */
export function secureAttributes(
    this: void,
    frame: SecureFrame,
    entries: readonly SecureAttribute[],
    options: SecureOptions = {},
): Result<SecureInstallation> {
    const writes = entries as OwnedReadonlyArray<SecureAttribute>;
    if (isSecret(writes) || writes.length === 0) return fail("Expected readable secure attributes");
    const identity = ownedArray<unknown>();
    for (const entry of writes) {
        if (isSecret(entry) || !attributeName(entry.name) || isSecret(entry.value))
            return fail("Invalid or restricted secure attribute");
        identity.push(entry.name, entry.value);
    }
    return installSecure(frame, "attributes:" + writes[0].name, options, identity, (transaction, dispose) => {
        const target = secureFrame(frame);
        if (!target.ok) return target;
        for (const entry of writes) {
            const { name, value } = entry;
            const claim = transaction.claim(frame, "attribute:" + name);
            if (!claim.ok) return claim;
            const previous = frame.GetAttribute(name);
            if (isSecret(previous)) return fail("Secure attribute is unreadable: " + name);
            if (previous === value) continue;
            transaction.defer(() => {
                const current = frame.GetAttribute(name);
                if (!isSecret(current) && current === value) setAttribute(frame, name, previous);
            });
            setAttribute(frame, name, value);
        }
        return ok({ dispose });
    });
}
