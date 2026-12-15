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

local function objectFromEntries(entries)
    local record = {}
    for _, pair in ipairs(entries) do record[pair[1]] = pair[2] end
    return record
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

local function copyAllFields(target, ...)
    for index = 1, select("#", ...) do
        copyFields(target, (select(index, ...)))
    end
    return target
end

local function copyStructuralFields(target, source)
    if type(source) == "table" then
        for key in pairs(source) do target[key] = source[key] end
    end
    return target
end

-- Object literals with spreads chain these instead of building the object in a closure.
local function copyNullableFields(target, source)
    if source ~= nil then
        for key, value in pairs(source) do target[key] = value end
    end
    return target
end

local function selectValue(test, yes, no)
    if test then return yes end
    return no
end

local function setField(target, key, value)
    target[key] = value
    return target
end

-- Optional access on a value that cannot be read twice, such as a call result, without a closure.
local function fieldOf(target, key)
    if target ~= nil then return target[key] end
    return nil
end

-- `??` whose fallback is a literal or a plain path, which may be evaluated eagerly.
local function nullishOr(value, fallback)
    if value == nil then return fallback end
    return value
end

local function copyStructuralSources(target, ...)
    for index = 1, select("#", ...) do
        copyStructuralFields(target, (select(index, ...)))
    end
    return target
end

local function restFields(source, skipped)
    local result = {}
    for key, value in pairs(source) do
        if not skipped[key] then result[key] = value end
    end
    return result
end

local function restStructuralFields(source, skipped)
    local result = {}
    for key in pairs(source) do
        if not skipped[key] then result[key] = source[key] end
    end
    return result
end
local function tableHas(key, target)
    return target[key] ~= nil
end
