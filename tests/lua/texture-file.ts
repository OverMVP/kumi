import type { Texture } from "../../wow/frames";
import type { SecretValue } from "../../wow/native";
import { setTextureFile } from "../../wow/texture-fill";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

declare const acceptedTexture: Texture;
declare const rejectedTexture: Texture;
declare const unavailableTexture: Texture;
declare const opaqueFileId: SecretValue<number>;
declare function observedOpaqueFileId(this: void): boolean;

loadstring(`
    opaqueFileId = {}
    function issecretvalue(value) return value == opaqueFileId end
    local observed
    acceptedTexture = { SetTexture = function(_, id) observed = id; return true end }
    rejectedTexture = { SetTexture = function() return false end }
    unavailableTexture = { SetTexture = function() error("restricted") end }
    function observedOpaqueFileId() return observed == opaqueFileId end
`)();

if (!setTextureFile(acceptedTexture, opaqueFileId) || !observedOpaqueFileId()) {
    error("The renderer must receive the original opaque file ID");
}
if (setTextureFile(rejectedTexture, opaqueFileId) || setTextureFile(unavailableTexture, opaqueFileId)) {
    error("The caller must be able to render a fallback when a native sink refuses an ID");
}
print("texture-file: opaque forwarding and native fallback passed");
