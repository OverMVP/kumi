local function objectKeys(record)
    local keys = {}
    for key in pairs(record) do keys[#keys + 1] = key end
    return keys
end

local function objectEntries(record)
    local entries = {}
    for key, value in pairs(record) do entries[#entries + 1] = { key, value } end
    return entries
end

local function objectValues(record)
    local values = {}
    for _, value in pairs(record) do values[#values + 1] = value end
    return values
end

local function objectDescriptor(record, key)
    if type(record) ~= "table" then return end
    local value = rawget(record, key)
    if value ~= nil then
        return { value = value, writable = true, enumerable = true, configurable = true }
    end
end

local function copyFields(target, source)
    for key, value in pairs(source) do target[key] = value end
    return target
end

local function restFields(source, skipped)
    local result = {}
    for key, value in pairs(source) do
        if not skipped[key] then result[key] = value end
    end
    return result
end
