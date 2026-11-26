local function byteCharAt(value, offset)
    if offset ~= offset then offset = 0 end
    if offset < 0 or offset >= #value then return "" end
    return value:sub(offset + 1, offset + 1)
end

local function byteAt(value, offset)
    if offset >= 0 and offset < #value and offset == math.floor(offset) then
        return value:sub(offset + 1, offset + 1)
    end
end

local function byteCharCodeAt(value, offset)
    if offset ~= offset then offset = 0 end
    if offset < 0 or offset >= #value then return 0 / 0 end
    return value:byte(offset + 1)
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

local function byteSubstring(value, first, last)
    if first < 0 or first ~= first then first = 0 end
    if last ~= nil and (last < 0 or last ~= last) then last = 0 end
    local length = #value
    first = math.min(length, math.floor(first))
    last = last == nil and length or math.min(length, math.floor(last))
    if first > last then first, last = last, first end
    return value:sub(first + 1, last)
end

local function byteReplace(value, needle, replacement)
    local first, last = value:find(needle, 1, true)
    if first == nil then return value end
    return value:sub(1, first - 1) .. replacement .. value:sub(last + 1)
end

local function byteEndsWith(value, suffix, last)
    local limit = #value
    if last ~= nil then
        if last ~= last or last <= 0 then limit = 0
        else limit = math.min(limit, math.floor(last)) end
    end
    return #suffix <= limit and value:sub(limit - #suffix + 1, limit) == suffix
end

local function byteStartsWith(value, prefix, offset)
    local start = relativeOffset(offset, #value, 0)
    if offset ~= nil and offset < 0 then start = 0 end
    return value:sub(start + 1, start + #prefix) == prefix
end

local function byteIndexOf(value, needle, offset)
    local start = relativeOffset(offset, #value, 0)
    if offset ~= nil and offset < 0 then start = 0 end
    local found = value:find(needle, start + 1, true)
    return found and found - 1 or -1
end

local function byteIncludes(value, needle, offset)
    local start = relativeOffset(offset, #value, 0)
    if offset ~= nil and offset < 0 then start = 0 end
    return value:find(needle, start + 1, true) ~= nil
end
local function byteTrim(value)
    return (value:match("^%s*(.-)%s*$"))
end

local function byteTrimEnd(value)
    return (value:match("^(.-)[%s\194\160\239\187\191]*$"))
end

local function byteRepeat(value, count)
    return value:rep(math.floor(count))
end

local function byteSplit(value, separator)
    local parts = {}
    if separator == nil then return { value } end
    if separator == "" then
        for index = 1, #value do parts[index] = value:sub(index, index) end
        return parts
    end
    local start = 1
    while true do
        local first, last = value:find(separator, start, true)
        if first == nil then
            parts[#parts + 1] = value:sub(start)
            return parts
        end
        parts[#parts + 1] = value:sub(start, first - 1)
        start = last + 1
    end
end
