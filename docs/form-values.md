# Form and store values

Declare each writable string key as an own, enumerable property in `useForm` or `createStateStore` defaults. Use a concrete value. Defaults of `false`, `0`, and `""` are valid. Properties with `undefined` or `null` defaults are omitted from the writable fields.

- `form.setValue(key, value)` and `store.set(key, value)` require a declared key and a concrete value. Both `undefined` and `null` return a failed `Result`.
- `form.setValues(patch)` and `store.patch(patch)` take concrete values from the patch's own, enumerable string keys. They treat `undefined` and `null` as omitted, matching Lua 5.1 tables. A concrete value for an undeclared key rejects the entire patch before validation, persistence, or field value changes.
- A rejected form write for a nil value or undeclared key publishes a field issue with code `form-write`. Read it from `form.issues` or `form.formState.getFieldErrors(key)`, including after a void field callback such as `register(key).onChange`. A successful write clears the issue for the field it updates. Use `clearErrors`, `reset`, or `revert` to clear issues for undeclared keys.
