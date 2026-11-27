import type { Binding, FocusRef } from "@kumi/core";
import type { NativeViewOptions } from "@kumi/wow";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork, uiFont } from "../api/native-art";

const searchIcon = [{ source: artwork("Search").path, x: 10, y: 6, width: 20, height: 20 }] as const;

interface SearchFieldProps {
    label: string;
    placeholder: string;
    maxLetters?: number;
    value: Binding<string>;
    ref?: FocusRef;
    onChange(this: void, value: string): void;
    onBlur?(this: void): void;
    onEdit?(this: void): void;
    onEnter?(this: void): void;
    onEscape?(this: void): void;
}

export function SearchField(props: SearchFieldProps) {
    function change(value: string) {
        props.onChange(value);
        props.onEdit?.();
    }

    return <input unstyled type="search" label={props.label} placeholder={props.placeholder} maxLetters={props.maxLetters}
        className={styles.search} value={props.value} ref={props.ref} nativeImageLayers={searchIcon}
        onChange={change} onBlur={props.onBlur} onEnter={props.onEnter} onEscape={props.onEscape} />;
}

export const searchSkin: NonNullable<NativeViewOptions["inputSkin"]> = {
    unstyled: true, control: styles.search, caption: styles.searchHint,
};

export const styleSearchInput: NonNullable<NativeViewOptions["input"]> = (edit, _props, _scope, hint) => {
    uiFont(edit, 15);
    if (hint !== undefined) uiFont(hint, 14);

};
