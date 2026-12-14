import type { Frame } from "../../wow/frames";
import type { RGB } from "../../utils";
import { attachPixelPanel, prepareNativePanel, reusePixelPanel } from "../../wow/pixel-panel";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;

declare function makePanelHost(this: void): Frame;
/** Alpha of the shown textures on a draw layer, or -1 when they disagree. */
declare function layerAlpha(this: void, host: Frame, layer: "BACKGROUND" | "BORDER"): number;
declare function textureCount(this: void, host: Frame): number;
declare function shownTextures(this: void, host: Frame): number;

loadstring(`
    local textureMethods = {}
    textureMethods.__index = textureMethods
    function textureMethods:SetSnapToPixelGrid() end
    function textureMethods:SetTexelSnappingBias() end
    function textureMethods:ClearAllPoints() end
    function textureMethods:SetPoint() end
    function textureMethods:SetSize() end
    function textureMethods:SetTexCoord() end
    function textureMethods:SetHorizTile() end
    function textureMethods:SetVertTile() end
    function textureMethods:SetTexture() return true end
    function textureMethods:Show() self.shown = true end
    function textureMethods:Hide() self.shown = false end
    function textureMethods:SetColorTexture(r, g, b, a) self.alpha = a end
    function textureMethods:SetVertexColor(r, g, b, a) self.alpha = a end

    function makePanelHost()
        local host = { textures = {} }
        function host:CreateTexture(_, layer)
            local texture = setmetatable({ layer = layer, shown = false, alpha = 1 }, textureMethods)
            table.insert(self.textures, texture)
            return texture
        end
        function host:GetEffectiveScale() return 1 end
        return host
    end

    function layerAlpha(host, layer)
        local alpha
        for _, texture in ipairs(host.textures) do
            if texture.shown and texture.layer == layer then
                if alpha ~= nil and alpha ~= texture.alpha then return -1 end
                alpha = texture.alpha
            end
        end
        return alpha or -1
    end

    function textureCount(host) return #host.textures end
    function shownTextures(host)
        local count = 0
        for _, texture in ipairs(host.textures) do
            if texture.shown then count = count + 1 end
        end
        return count
    end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

const corner = { fill: "fill", outline: "outline", extent: 0.25 };
const host = makePanelHost();
const panel = attachPixelPanel(host, () => corner);
const style = { width: 120, height: 60, pixel: 1, fill: [0.1, 0.1, 0.1] as RGB, border: [0.4, 0.4, 0.4] as RGB };

const slot = makePanelHost();
prepareNativePanel(slot);
check(textureCount(slot) === 5 && shownTextures(slot) === 0, "Hidden equipment creates no visible art");
const live = reusePixelPanel(slot);
live.apply(style);
prepareNativePanel(slot);
check(
    textureCount(slot) === 5 && shownTextures(slot) === 5,
    "First paint reuses prepared layers and late warmup leaves an active skin alone",
);
live.dispose();
check(shownTextures(slot) === 0, "Prepared layers follow the normal lease cleanup");

panel.apply({ ...style, opacity: 0.5 });
check(
    layerAlpha(host, "BACKGROUND") === 0.5 && layerAlpha(host, "BORDER") === 0.5,
    "The outline follows the fill opacity by default",
);

panel.apply({ ...style, opacity: 0.5, borderOpacity: 0.25 });
check(layerAlpha(host, "BACKGROUND") === 0.5, "Border opacity leaves the fill alone");
check(layerAlpha(host, "BORDER") === 0.25, "Border opacity paints the square outline");

panel.apply({ ...style, radius: 4, opacity: 0.75, borderOpacity: 2 });
check(layerAlpha(host, "BACKGROUND") === 0.75, "Rounded fill pieces use the fill opacity");
check(layerAlpha(host, "BORDER") === 1, "Rounded outline pieces use the clamped border opacity");

panel.apply({ ...style, borderEdge: "bottom", opacity: 0.3, borderOpacity: 0.7 });
check(shownTextures(host) === 2, "A bottom divider clears the other edges and rounded corners");
check(layerAlpha(host, "BORDER") === 0.7, "The bottom divider uses border opacity");
panel.apply(style);
check(shownTextures(host) === 5, "A full outline restores the other square edges");

panel.apply({ ...style, opacity: 1, borderOpacity: 0 / 0 });
check(shownTextures(host) === 0, "An invalid border opacity hides the panel");

print("pixel-panel: " + checks + " checks passed");
