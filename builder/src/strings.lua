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
-- ECMAScript whitespace. Match whole UTF-8 sequences, never individual
-- continuation bytes (for example 0xBF at the end of Cyrillic п).
local function spaceWidth(value, at)
    local a = value:byte(at)
    if a == 32 or (a >= 9 and a <= 13) then return 1 end
    if a < 194 then return 0 end
    local b, c = value:byte(at + 1, at + 2)
    if a == 194 and b == 160 then return 2 end
    if a == 226 then
        if b == 128 and c and (c >= 128 and c <= 138 or c == 168 or c == 169 or c == 175) then return 3 end
        if b == 129 and c == 159 then return 3 end
    elseif a == 239 and b == 187 and c == 191
        or a == 225 and b == 154 and c == 128
        or a == 227 and b == 128 and c == 128 then
        return 3
    end
    return 0
end

local function trimEdges(value, left)
    local first, last = 1, #value
    if left then
        while first <= last do
            local width = spaceWidth(value, first)
            if width == 0 then break end
            first = first + width
        end
    end
    while first <= last do
        local at = last
        local byte = value:byte(at)
        if byte >= 128 and byte < 192 then
            if at == first then break end
            at = at - 1
            byte = value:byte(at)
            if byte >= 128 and byte < 192 and at > first then at = at - 1 end
        end
        if spaceWidth(value, at) ~= last - at + 1 then break end
        last = at - 1
    end
    if first == 1 and last == #value then return value end
    return value:sub(first, last)
end

local function byteTrim(value)
    return trimEdges(value, true)
end

local function byteTrimEnd(value)
    return trimEdges(value, false)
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
