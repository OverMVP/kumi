local function objectKeys(record)
    local keys = {}
    for key in pairs(record) do keys[#keys + 1] = key end
    return keys
end

local function copyFields(target, source)
    for key, value in pairs(source) do target[key] = value end
end
