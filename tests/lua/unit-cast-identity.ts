import { readUnitCast, reveal } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockCastKind(this: void, kind: string): void;

loadstring(`
    local kind = "cast"
    function mockCastKind(nextKind) kind = nextKind end
    function UnitCastingInfo(unit)
        if kind == "cast" then
            return "Test cast", "Test cast", 134400, 1000, 3000, false, "Cast-GUID", false, 12, 17
        elseif kind == "legacy" then
            return "Legacy cast", "Legacy cast", 134400, 1000, 3000, false, "Legacy-GUID", false, 12
        end
    end
    function UnitChannelInfo(unit)
        if kind == "channel" then
            return "Test channel", "Test channel", 134400, 1000, 3000, false, false, 12, false, 0, 33
        end
    end
`)();

function expect(condition: boolean, label: string) {
    if (!condition) error(label);
}

const cast = readUnitCast("player");
expect(reveal(cast?.castGUID) === "Cast-GUID", "Casting information keeps its GUID");
expect(reveal(cast?.castBarID) === 17, "Casting information keeps its bar ID");

mockCastKind("channel");
const channel = readUnitCast("player");
expect(channel?.channel === true, "A channel remains a channel");
expect(reveal(channel?.castBarID) === 33, "Channel information keeps its bar ID");
expect(channel?.castGUID === undefined, "Channel information can omit its GUID");

mockCastKind("legacy");
const legacy = readUnitCast("player");
expect(reveal(legacy?.castGUID) === "Legacy-GUID", "A client can provide only a GUID");
expect(legacy?.castBarID === undefined, "A client can omit the optional bar ID");

mockCastKind("idle");
expect(readUnitCast("player") === undefined, "An idle unit has no cast identity");
