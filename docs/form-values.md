
# Form and store values

Give every writable field an own default. `false`, `0`, and `""` are valid defaults. A field declared with only `undefined` or `null` does not become writable.

## Choose when changes apply

Use a local `useForm` draft when the user explicitly submits settings. Validate that draft before patching the shared store. For live settings, supply the store as `values` and use field bindings; a valid edit can update the store and the mounted view immediately.

```ts
const changed = form.setValue("showHints", false)
if (!changed.ok) feedback.value = changed.reason
```

`form.setValue` and `store.set` require a declared field and a concrete value. Their patch operations treat nil values as omitted. A concrete value for an undeclared field rejects the whole patch before validation, persistence, or publication.

Read a rejected field write from `form.issues` or `form.formState.getFieldErrors(key)`. The form reports code `form-write`. A successful edit clears the write error for that field. Use [the form guide](components.md#form-state-and-validation) for touched state, focus, and submit behavior, and [the store guide](state.md) for persistence.
