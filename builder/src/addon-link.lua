if type(addonApp) ~= "table" then error("A native WoW addon requires its shared addon table", 0) end
local nativeRegistry = rawget(addonApp, "KumiNativeLua")
if nativeRegistry == nil then
    nativeRegistry = { abi = 2, build = nativeBuild, modules = {}, classPrototypes = setmetatable({}, { __mode = "kv" }) }
    rawset(addonApp, "KumiNativeLua", nativeRegistry)
elseif type(nativeRegistry) ~= "table" or nativeRegistry.abi ~= 2 or nativeRegistry.build ~= nativeBuild then
    error("Native Kumi runtime mismatch for " .. tostring(addonName), 0)
end

local sharedModules = nativeRegistry.modules
local function cachedNativeModule(key, fingerprint)
    local entry = sharedModules[key]
    if entry == nil then return end
    if entry.fingerprint ~= fingerprint then error("Native Kumi module mismatch for " .. key, 0) end
    if entry.value == nil then error("Circular native Kumi initialization of " .. key, 0) end
    return entry.value
end

local function initializeNativeModule(key, fingerprint, initialize, ...)
    local entry = { fingerprint = fingerprint }
    sharedModules[key] = entry
    local ok, value = pcall(initialize, ...)
    if not ok then
        sharedModules[key] = nil
        error(value, 0)
    end
    entry.value = value
    return value
end
