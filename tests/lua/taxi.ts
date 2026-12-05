import { createRuntime } from "../../src/runtime";
import { readOnTaxi, watchTaxiEarlyLanding, watchTaxiSelection, type TaxiSelection } from "../../wow/taxi";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function print(this: void, message: string): void;
declare function take(this: void, slot: number): void;
declare function early(this: void): void;
declare function readCount(this: void): number;
declare function taxiState(this: void, state: "off" | "on" | "secret"): void;
declare function blockedMap(this: void, blocked: boolean): void;

loadstring(`
    local handlers, reads, secret = {}, 0, {}
    local riding, blocked
    function hooksecurefunc(name, callback) handlers[name] = callback end
    function issecretvalue(value) return value == secret end
    function canaccesstable(value) return value == nil or not value.locked end
    function GetTaxiMapID() reads = reads + 1; return 12 end
    function GetNumRoutes() return 2 end
    function TaxiGetNodeSlot(_, hop, source)
        return source and hop or hop + 1
    end
    function TaxiNodeName(slot) return slot == 3 and "Gadgetzan" or nil end
    function UnitOnTaxi() return riding end
    function taxiState(state)
        if state == "secret" then riding = secret else riding = state == "on" end
    end
    function blockedMap(value) blocked = value end
    function readCount() return reads end
    function geterrorhandler() return error end
    function TakeTaxiNode(slot) handlers.TakeTaxiNode(slot) end
    function TaxiRequestEarlyLanding() handlers.TaxiRequestEarlyLanding() end
    take = TakeTaxiNode
    early = TaxiRequestEarlyLanding
    C_TaxiMap = { GetAllTaxiNodes = function()
        if blocked then return { locked = true } end
        return { { slotIndex = 1, nodeID = 25 }, { slotIndex = 2, nodeID = 30 }, { slotIndex = 3, nodeID = 40 } }
    end }
`)();

function check(this: void, passed: boolean, problem: string) {
    if (!passed) error(problem);
}

const scope = createRuntime(() => () => {}).scope();
let observed: TaxiSelection = {};
let enabled = false;
let earlyLandings = 0;
const selection = watchTaxiSelection(scope, route => { observed = route; }, () => enabled);
const landing = watchTaxiEarlyLanding(scope, () => { earlyLandings += 1; });
check(selection.ok && landing.ok, "Passive hooks install on the native taxi actions");

take(3);
check(readCount() === 0 && observed.routeKey === undefined, "A disabled consumer leaves the route unread");
enabled = true;
take(3);
check(observed.destination === "Gadgetzan" && observed.routeKey === "12:25:30:40", "Both hops contribute to a stable route key");

blockedMap(true);
take(3);
check(observed.destination === "Gadgetzan" && observed.routeKey === undefined, "A restricted map produces an unknown estimate");
taxiState("secret");
check(readOnTaxi() === undefined, "A secret flag stays unknown");
taxiState("off");
check(readOnTaxi() === false, "A readable false means the taxi has landed");
taxiState("on");
check(readOnTaxi() === true, "A readable true means the taxi is airborne");
early();
check(earlyLandings === 1, "Early landing is observed");
scope.dispose();
early();
take(3);
check(earlyLandings === 1 && readCount() === 2, "A disposed scope no longer reads or reports taxi events");
print("Taxi selection, secret values, early landing and scope tests passed");
