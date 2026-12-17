import { devBuild as diagnostics } from "../../src/dev-build";
import { devMark } from "../../wow/dev-mark";

export function branch(this: void, devBuild: boolean): string {
    let result = "";
    if (diagnostics) {
        devMark("fixture", "called by dev only");
        result = "diagnostic marker";
    }
    else result = "release marker";
    if (devBuild) result += "ordinary parameter";
    return result;
}
