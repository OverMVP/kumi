import type { Binding } from "@kumi/core";
import type { NativeViewOptions } from "@kumi/wow";
import styles from "@kumi/styles/shared/ui/Controls";
import { drawGlyph, uiFont } from "../api/native-art";

interface SearchFieldProps {
    label: string;
    placeholder: string;
    maxLetters?: number;
    value: Binding<string>;
    onChange(this: void, value: string): void;
    onEnter?(this: void): void;
    onEscape?(this: void): void;
}

export function SearchField({ label, placeholder, maxLetters, value, onChange, onEnter, onEscape }: SearchFieldProps) {
    return <input unstyled type="search" label={label} placeholder={placeholder} maxLetters={maxLetters}
        className={styles.search} value={value} onChange={onChange} onEnter={onEnter} onEscape={onEscape} />;
}

export const searchSkin: NonNullable<NativeViewOptions["inputSkin"]> = {
    unstyled: true, control: styles.search, caption: styles.searchHint,
};

export const styleSearchInput: NonNullable<NativeViewOptions["input"]> = (edit, _props, _scope, hint) => {
    uiFont(edit, 15);
    if (hint !== undefined) uiFont(hint, 14);
    drawGlyph(edit, "Search", 20, 10);
};
