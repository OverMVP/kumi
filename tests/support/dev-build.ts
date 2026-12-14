import { devBuild as diagnostics } from "../../src/dev-build";

export function branch(this: void, devBuild: boolean): string {
    let result = "";
    if (diagnostics) result = "diagnostic marker";
    else result = "release marker";
    if (devBuild) result += "ordinary parameter";
    return result;
}
