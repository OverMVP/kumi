local function numberFinite(value)
    return type(value) == "number" and value == value and value > -math.huge and value < math.huge
end

local function numberInteger(value)
    return numberFinite(value) and value % 1 == 0
end

local function numberValue(value)
    local kind = type(value)
    if kind == "number" then return value end
    if kind == "boolean" then return value and 1 or 0 end
    if kind == "string" then
        local numeric = tonumber(value)
        if numeric ~= nil then return numeric end
        if value == "Infinity" then return math.huge end
        if value == "-Infinity" then return -math.huge end
        if value:match("^%s*$") then return 0 end
    end
    return 0 / 0
end

local function numberMin(...)
    local best = math.huge
    for index = 1, select("#", ...) do
        local value = select(index, ...)
        if value ~= value then return value end
        if value < best or value == 0 and best == 0 and 1 / value < 0 then best = value end
    end
    return best
end

local function numberMax(...)
    local best = -math.huge
    for index = 1, select("#", ...) do
        local value = select(index, ...)
        if value ~= value then return value end
        if value > best or value == 0 and best == 0 and 1 / value > 0 then best = value end
    end
    return best
end
