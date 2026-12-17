import { createModuleContainer } from "../../src/module";
import { Inject as Input, Injectable as Service, Module as Blueprint, ModuleType, ThemeBuilder, moduleInput } from "@kumi/core";

const flags = moduleInput<{ active: boolean }>("flags");

@Service()
class Panel {
    constructor(@Input(flags) readonly flags: { active: boolean }) {}
    get active() { return this.flags.active; }
}

const options = { id: "panel", providers: [Panel], exports: { panel: Panel } } as const;

@Blueprint(options)
export class PanelModule extends ModuleType<typeof options> {}

export function read() {
    const modules = createModuleContainer();
    modules.bind(flags, { active: false });
    return modules.resolve(PanelModule);
}

export function theme() {
    return new ThemeBuilder({ enabled: true, gap: 5 }).add("Compact", { enabled: false, gap: 0 }).build();
}
