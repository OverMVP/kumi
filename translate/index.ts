export type Translate = (this: void, key: string, ...values: (string | number)[]) => string;

const identity: Translate = key => key;
let translate = identity;

export function configureTranslation(resolve?: Translate): void {
    translate = resolve ?? identity;
}

const t: Translate = (key, ...values) => translate(key, ...values);

export function useT(): Translate {
    return t;
}
