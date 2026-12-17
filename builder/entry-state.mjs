// Local IDs and analysis results are valid only while lowering a single entry.
export function entryState() {
    const nativeCalls = new WeakMap();
    const templates = new WeakMap();
    const templateInputs = new WeakMap();
    const liftedBatches = new WeakMap();
    const subscriptionGroups = new WeakMap(), subscriptionRefs = new WeakMap();
    const records = ["kumi-project-1"];
    const emit = (...parts) => records.push(parts.join("\t"));
    const text = value => Buffer.from(value, "utf8").toString("hex");
    const ids = new Map();
    const textureIds = new Map();
    const pathsById = [];
    const stack = [];
    const bindings = new Map();
    const forwardedRest = new WeakSet();
    const packedRest = new WeakSet();
    const delayedReferences = new WeakSet();
    const capturedVariables = new WeakSet();
    const patternParameters = new WeakMap();
    const addonSourceFiles = new WeakMap();
    let unique = 0;
    const nextId = () => ++unique;
    function resetBindings() {
        bindings.clear();
        unique = 0;
    }
    return {
        nativeCalls, templates, templateInputs, liftedBatches, subscriptionGroups, subscriptionRefs,
        records, emit, text, ids, textureIds, pathsById, stack, bindings, forwardedRest, packedRest,
        delayedReferences, capturedVariables, patternParameters, addonSourceFiles, nextId, resetBindings,
    };
}
