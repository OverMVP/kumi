import type { TSESTree } from "@typescript-eslint/utils";
import { analyze, createRule } from "../analysis.ts";

const nativeProps = new Set([
    "ref",
    "nodeRef",
    "nativeAuraFollower",
    "nativeRelativeLayout",
    "secureUnit",
    "secureStateHandler",
    "secureAction",
    "secureClickTarget",
    "nativeBinding",
    "nativeScale",
]);
const geometry = new Set(["width", "height", "left", "top", "right", "bottom", "gap", "padding", "margin"]);

export default createRule({
    name: "css-layout",
    meta: {
        type: "suggestion",
        docs: { description: "Keep fixed presentation geometry in the component's stylesheet." },
        schema: [],
        messages: {
            layout: "Move this fixed presentation geometry into a CSS module. Use CSS variables for settings-driven dimensions.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            JSXOpeningElement(node) {
                if (node.name.type !== "JSXIdentifier" || node.name.name !== "div") return;
                const attributes = new Map<string, { node: TSESTree.Node; value: unknown }>();
                for (const attribute of node.attributes) {
                    if (attribute.type === "JSXSpreadAttribute") {
                        const values = analysis.constant(attribute.argument);
                        if (typeof values !== "object" || values === null) return;
                        for (const [name, value] of Object.entries(values))
                            attributes.set(name, { node: attribute, value });
                    } else if (attribute.name.type === "JSXIdentifier") {
                        const value = attribute.value;
                        attributes.set(attribute.name.name, {
                            node: attribute,
                            value:
                                value?.type === "JSXExpressionContainer"
                                    ? analysis.constant(value.expression)
                                    : value?.type === "Literal"
                                      ? value.value
                                      : true,
                        });
                    }
                }
                if ([...attributes.keys()].some((name) => nativeProps.has(name) || name.startsWith("secure"))) return;
                const anchor = attributes.get("anchor");
                if (anchor !== undefined) {
                    const value = anchor.value;
                    if (
                        typeof value !== "object" ||
                        value === null ||
                        !("point" in value) ||
                        ![
                            "TOPLEFT",
                            "TOP",
                            "TOPRIGHT",
                            "LEFT",
                            "CENTER",
                            "RIGHT",
                            "BOTTOMLEFT",
                            "BOTTOM",
                            "BOTTOMRIGHT",
                        ].includes(String(value.point)) ||
                        Object.keys(value).some((key) => !["point", "x", "y"].includes(key))
                    )
                        return;
                    if (
                        value.point !== "TOPLEFT" &&
                        !["width", "height"].every((name) => typeof attributes.get(name)?.value === "number")
                    )
                        return;
                }
                const inline = attributes.get("style");
                const styles = typeof inline?.value === "object" && inline.value !== null ? inline.value : {};
                const fixedStyle = Object.entries(styles).some(
                    ([name, value]) => geometry.has(name) && (typeof value === "number" || typeof value === "string"),
                );
                const fixedProp = ["width", "height"].find((name) => {
                    const value = attributes.get(name)?.value;
                    return typeof value === "number" || typeof value === "string";
                });
                if (anchor !== undefined || fixedProp !== undefined || fixedStyle) {
                    context.report({
                        node:
                            anchor?.node ??
                            (fixedProp === undefined ? inline?.node : attributes.get(fixedProp)?.node) ??
                            node,
                        messageId: "layout",
                    });
                }
            },
        };
    },
});
