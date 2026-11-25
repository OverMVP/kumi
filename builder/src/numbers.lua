local function numberFinite(value)
    return type(value) == "number" and value == value and value > -math.huge and value < math.huge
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
