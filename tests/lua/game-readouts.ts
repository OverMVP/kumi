import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { previewItemAppearance, readBagItemDetails, readMapArtLayer } from "@kumi/wow";
import { splitMoney } from "../../utils/format";
import { createPerformanceSource } from "../../wow/performance";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function reads(this: void): number;
function check(condition: boolean, message: string) {
    if (!condition) error(message);
}
loadstring(`
local count = 0
function GetFramerate() count=count+1 return 144+count end
function GetNetStats() return 0,0,45,42 end
function reads() return count end
C_Map = {
    GetMapArtLayers=function() return {{layerWidth=300, layerHeight=256, tileWidth=256, tileHeight=256}} end,
    GetMapArtLayerTextures=function(id, layer) if id==2 then return {7} end return {7,8} end,
}
C_Item = { GetItemInfo=function() return "Boots","item:123",0,15 end }
function DressUpLink(link) return link == "item:123" end
function ExtractHyperlinkString(link) return "item", "test", "appearance" end
function DressUpTransmogLink(link) return link == "appearance" end
`)();
const details = readBagItemDetails(123);
check(details.ok && details.value?.quality === 0 && details.value.level === 15, "Keep poor quality");
check(previewItemAppearance(123) && !previewItemAppearance(123, "item:999"), "Prefer the exact link");
check(previewItemAppearance(123, "item:999", "visual") && !previewItemAppearance(), "Appearance and no fallback");
check(readMapArtLayer(1)?.textures[1] === 8 && !readMapArtLayer(2) && !readMapArtLayer(1, 1, 1), "Complete bounded art");
const price = splitMoney(-10203);
check(price.negative && price.gold === 1 && price.silver === 2 && price.copper === 3 && splitMoney(99.9).silver === 1, "Split amounts");
const store = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
);
const scope = store.scope();
const source = withReactiveScope(scope, createPerformanceSource);
if (!source.ok) error(source.reason);
const toolbar = scope.fork();
const minimap = scope.fork();
const barFps = withReactiveScope(toolbar, () => source.value("fps"));
const mapFps = withReactiveScope(minimap, () => source.value("fps"));
const ping = withReactiveScope(toolbar, () => source.value("ms"));
if (!barFps.ok || !mapFps.ok || !ping.ok) error("Could not subscribe to performance readings");
check(barFps.value(0) === 145 && mapFps.value(0) === 145 && reads() === 1, "Duplicate FPS read");
check(ping.value(0) === 42, "Prefer world latency");
loadstring("function GetNetStats() return 0,0,45,nil end")();
check(ping.value(0) === 42 && ping.value(1) === 45, "Cache ping for one tick and fall back to home");
loadstring("function GetNetStats() error('temporarily unavailable') end")();
check(ping.value(2) === undefined, "Missing latency must not display zero");
toolbar.dispose();
check(mapFps.value(1) === 146, "Second subscriber stopped updating");
minimap.dispose();
const next = withReactiveScope(scope, () => source.value("fps"));
if (!next.ok) error(next.reason);
check(next.value(1) === 147, "Last subscriber retained stale data");
scope.dispose();
print("Game readouts passed");
