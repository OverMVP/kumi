local function nativeView(fixture, quantum)
    local frames, regions, writes = 0, 0, 0
    local callbacks = {}
    local function settle()
        for _ = 1, 80 do
            local run = table.remove(callbacks, 1)
            if not run then return end
            run()
        end
        error("native renderer did not settle")
    end
    local function clock(_, run)
        local cancelled = false
        callbacks[#callbacks + 1] = function() if not cancelled then run() end end
        return function() cancelled = true end
    end
    local function frame(kind, parent)
        local object = { parent = parent, shown = true, width = 0, height = 0, scripts = {}, children = {}, regions = {}, protected = false }
        function object:GetObjectType() return kind end
        function object:GetParent() return self.parent end
        function object:IsForbidden() return false end
        function object:IsAnchoringSecret() return false end
        function object:IsProtected() return self.protected, self.protected end
        function object:GetEffectiveScale() return 1 end
        function object:GetWidth() return self.width end
        function object:GetHeight() return self.height end
        function object:GetSize() return self.width, self.height end
        function object:SetSize(w, h) self.width, self.height = w, h; writes = writes + 1 end
        function object:SetWidth(w) self:SetSize(w, self.height) end
        function object:SetHeight(h) self:SetSize(self.width, h) end
        function object:SetPoint(anchor, target, from, x, y)
            self.point = { anchor = anchor, target = target, from = from, x = x, y = y }
            writes = writes + 1
        end
        function object:ClearAllPoints() self.point = nil; writes = writes + 1 end
        function object:IsShown() return self.shown end
        function object:IsVisible() return self.shown and (self.parent == nil or self.parent:IsVisible()) end
        function object:SetShown(value) self.shown = value; writes = writes + 1 end
        function object:Hide() self:SetShown(false) end
        function object:Show() self:SetShown(true) end
        function object:SetAlpha(alpha) self.alpha = alpha; writes = writes + 1 end
        function object:HasScript(name) return kind == "Frame" and name == "OnSizeChanged" end
        function object:GetScript(name) return self.scripts[name] end
        function object:HookScript(name, callback) self.scripts[name] = callback end
        return object
    end
    local parent = frame("Frame")
    parent.width, parent.height = 600, 400
    function parent:CreateFontString() error("expected a region on the root frame") end
    local function addFont(root)
        local caption = frame("FontString", root)
        function caption:SetText(value) self.text = value; writes = writes + 1 end
        function caption:GetText() return self.text end
        function caption:GetFont() return "Probe.ttf", 12, "" end
        function caption:GetStringWidth() return #(self.text or "") * 7 end
        function caption:GetStringHeight() return 12 end
        function caption:GetUnboundedStringWidth() return self:GetStringWidth() end
        function caption:CanWordWrap() return true end
        function caption:SetWordWrap() end
        function caption:GetSpacing() return 0 end
        regions = regions + 1
        root.regions[#root.regions + 1] = caption
        return caption
    end
    local combat = false
    _G.InCombatLockdown = function() return combat end
    _G.GetPhysicalScreenSize = function() return 1024, 768 end
    local function displayFrame()
        local receiver = {}
        function receiver:SetScript(name, callback) self[name] = callback end
        function receiver:RegisterEvent(name) self[name] = true; return true end
        function receiver:UnregisterEvent(name) self[name] = nil end
        function receiver:IsEventRegistered(name) return self[name] == true end
        return receiver
    end
    _G.CreateFrame = function(kind, name, holder)
        if kind == "Frame" and name == nil and holder == nil then return displayFrame() end
        assert(kind == "Frame" and name == nil and holder)
        local root = frame(kind, holder)
        root.CreateFontString = addFont
        function root:CreateTexture()
            local texture = frame("Texture", self)
            function texture:SetTexture(source) self.source = source; writes = writes + 1 end
            self.regions[#self.regions + 1] = texture
            regions = regions + 1
            return texture
        end
        frames = frames + 1
        holder.children[#holder.children + 1] = root
        return root
    end
    local function count(run)
        local instructions = 0
        debug.sethook(function() instructions = instructions + quantum end, "", quantum)
        local ok, err = pcall(run)
        debug.sethook()
        assert(ok, err)
        return instructions
    end
    local function run(manual)
        frames, regions, writes = 0, 0, 0
        local runtime = fixture.createViewRuntime(clock)
        local state
        local cold = count(function()
            state = fixture.mountView(parent, runtime, manual)
            assert(state.mounted.ok, state.mounted.reason)
            settle()
        end)
        local mounted, caption = state.mounted.value, state.caption()
        assert(mounted.frame.width == 180 and mounted.frame.height == 70)
        assert(caption and caption.width == 90 and caption.height == 15 and caption.text == "Presets" and caption.shown)
        assert(caption.point.anchor == "TOPLEFT" and caption.point.x == 8 and caption.point.y == -4)
        local coldWrites, coldFrames, coldRegions = writes, frames, regions
        local update = count(function()
            state.title.value, state.visible.value = "Layout", false
            if manual then
                assert(caption.text == "Presets" and caption.shown)
                assert(mounted.flushBindings().ok)
            end
            settle()
        end)
        assert(caption.text == "Layout" and not caption.shown and frames == coldFrames and regions == coldRegions)
        local updateWrites = writes - coldWrites
        assert(mounted.dispose().ok and state.caption() == nil and not mounted.frame.shown)
        local releasedWrites = writes
        state.title.value, state.visible.value = "Retired", true
        settle()
        assert(writes == releasedWrites and caption.text == "Layout")
        combat, parent.protected = true, true
        local denied = fixture.mountProtectedLayer(parent, runtime)
        assert(not denied.ok and frames == coldFrames)
        combat, parent.protected = false, false
        return { cold = cold, update = update, frames = coldFrames, regions = coldRegions, coldWrites = coldWrites, updateWrites = updateWrites }
    end
    local measurements = { watched = run(false), manual = run(true) }
    local runtime = fixture.createViewRuntime(clock)
    local state = fixture.mountInitialLayers(parent, runtime)
    assert(state.mounted.ok, state.mounted.reason)
    local mounted = state.mounted.value
    assert(mounted.frame.width == 120 and mounted.frame.height == 60, "initial CSS layout must finish before mount returns")
    local texture = mounted.frame.regions[1]
    assert(texture.source == "first.tga" and texture.width == 24 and texture.height == 20 and texture.shown)
    assert(texture.point.x == 3 and texture.point.y == -5)
    settle()
    local beforeFrames, beforeRegions, beforeWrites = frames, regions, writes
    state.layers.value = { state.layers.value[1] }
    settle()
    assert(writes == beforeWrites and frames == beforeFrames and regions == beforeRegions, "retained layer must not repaint")
    state.layers.value = { { source = "next.tga", x = 8, y = 9, width = 30, height = 18 } }
    settle()
    assert(texture.source == "next.tga" and texture.point.x == 8 and texture.point.y == -9 and texture.width == 30)
    assert(frames == beforeFrames and regions == beforeRegions, "layer updates must retain native regions")
    state.layers.value = {}
    settle()
    assert(not texture.shown)
    assert(mounted.dispose().ok)
    beforeWrites = writes
    state.layers.value = { { source = "retired.tga", x = 0, y = 0, width = 10, height = 10 } }
    settle()
    assert(writes == beforeWrites and not texture.shown, "disposed image binding must stop")

    local group = fixture.mountManualText(parent, runtime)
    assert(group.mounted.ok, group.mounted.reason)
    local flushText = assert(group.flush())
    local target, sibling = unpack(group.mounted.value.frame.regions)
    assert(target.text == "Selected" and sibling.text == "Unchanged")
    group.note.value, group.sibling.value = "Layout", "Awaiting full flush"
    flushText()
    assert(target.text == "Layout" and sibling.text == "Unchanged")
    group.note.value = "Included in full flush"
    assert(group.mounted.value.flushBindings().ok)
    assert(target.text == "Included in full flush" and sibling.text == "Awaiting full flush")
    assert(group.mounted.value.dispose().ok)
    beforeWrites = writes
    group.note.value = "Retired"
    flushText()
    assert(writes == beforeWrites and target.text == "Included in full flush")

    return measurements
end
return nativeView
