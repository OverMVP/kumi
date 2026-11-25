local function objectKeys(record)
    local keys = {}
    for key in pairs(record) do keys[#keys + 1] = key end
    return keys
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
