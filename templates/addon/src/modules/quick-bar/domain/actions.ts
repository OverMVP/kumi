export type ActionKind = "item" | "spell" | "toy";
export type Action = { readonly kind: ActionKind; readonly id: number };

const maxActionId = 2147483647;

export function actionKind(kind: string): kind is ActionKind {
    return kind === "item" || kind === "spell" || kind === "toy";
}

export function actionId(id: number | undefined): id is number {
    return id !== undefined && Number.isFinite(id) && id > 0 && id <= maxActionId && Math.floor(id) === id;
}

export function parseActionId(text: string): number | undefined {
    let id = 0;
    for (let index = 0; index < text.length; index += 1) {
        const digit = text.charCodeAt(index) - 48;
        if (digit < 0 || digit > 9) return undefined;
        id = id * 10 + digit;
        if (id > maxActionId) return undefined;
    }
    return actionId(id) ? id : undefined;
}
