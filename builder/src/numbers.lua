local function numberFinite(value)
    return type(value) == "number" and value > -math.huge and value < math.huge
end

local function numberNaN(value)
    return type(value) == "number" and value ~= value
end

local function numberInteger(value)
    return numberFinite(value) and value % 1 == 0
end

local function numberRound(value)
    if not numberFinite(value) or value == 0 then return value end
    local result = math.floor(value)
    if value - result >= 0.5 then result = result + 1 end
    if result == 0 and value < 0 then return -1 / math.huge end
    return result
end

local function numberFixed(value, digits)
    if value ~= value or value <= -1e21 or value >= 1e21 then return tostring(value) end
    local precision = math.floor(digits or 0)
    if precision < 0 or precision > 99 then
        error("toFixed() digits argument must be between 0 and 99", 0)
    end
    return string.format("%." .. precision .. "f", value)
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

local function numberMin2(left, right)
    if left ~= left then return left end
    if right ~= right then return right end
    if right < left or right == 0 and left == 0 and 1 / right < 0 then return right end
    return left
end

local function numberMax2(left, right)
    if left ~= left then return left end
    if right ~= right then return right end
    if right > left or right == 0 and left == 0 and 1 / right > 0 then return right end
    return left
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
