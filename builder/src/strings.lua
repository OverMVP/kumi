local function byteCharAt(value, offset)
    if offset ~= offset then offset = 0 end
    if offset < 0 or offset >= #value then return "" end
    return value:sub(offset + 1, offset + 1)
end

local function relativeOffset(offset, length, default)
    if offset == nil then return default end
    if offset ~= offset then return 0 end
    if offset < 0 then return math.max(0, length + math.ceil(offset)) end
    return math.min(length, math.floor(offset))
end

local function byteSlice(value, first, last)
    local length = #value
    return value:sub(relativeOffset(first, length, 0) + 1, relativeOffset(last, length, length))
end

local function byteEndsWith(value, suffix, last)
    local limit = #value
    if last ~= nil then
        if last ~= last or last <= 0 then limit = 0
        else limit = math.min(limit, math.floor(last)) end
    end
    return #suffix <= limit and value:sub(limit - #suffix + 1, limit) == suffix
end
