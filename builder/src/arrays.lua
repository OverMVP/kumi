local arrays = {}

local function isLuaArray(value)
    return type(value) == "table" and (value[1] ~= nil or next(value) == nil)
end

local function arrayIncludes(array, expected, offset)
    local length = #array
    local start = offset or 0
    if start ~= start then start = 0 end
    if start < 0 then start = length + math.ceil(start) else start = math.floor(start) end
    for index = math.max(0, start) + 1, length do
        local item = array[index]
        if rawequal(item, expected) or item ~= item and expected ~= expected then return true end
    end
    return false
end

local function arrayIndexOf(array, expected)
    for index = 1, #array do
        if rawequal(array[index], expected) then return index - 1 end
    end
    return -1
end

local function arrayJoin(array, separator)
    local parts = {}
    for index = 1, #array do parts[index] = tostring(array[index]) end
    return table.concat(parts, separator or ",")
end

local function arrayTakeTail(array, offset)
    local length = #array
    local start = offset
    if start ~= start then start = 0 end
    if start < 0 then start = math.max(0, length + math.ceil(start)) else start = math.floor(start) end
    local tail = {}
    for index = start + 1, length do tail[#tail + 1] = array[index] end
    for index = length, start + 1, -1 do array[index] = nil end
    return tail
end

local function arraySort(array, compare)
    table.sort(array, function(left, right) return compare(left, right) < 0 end)
    return array
end

local function arrayEvery(array, test)
    for index = 1, #array do
        if not test(array[index], index - 1, array) then return false end
    end
    return true
end

local function arraySome(array, test)
    for index = 1, #array do
        if test(array[index], index - 1, array) then return true end
    end
    return false
end

local function arrayMap(array, map)
    local result = {}
    for index = 1, #array do result[index] = map(array[index], index - 1, array) end
    return result
end

local function arrayAppend(target, source)
    local offset = #target
    for index = 1, #source do target[offset + index] = source[index] end
end
local function arrayFlatMap(array, map)
    local result = {}
    local next = 1
    for index = 1, #array do
        local value = map(array[index], index - 1, array)
        if isLuaArray(value) then
            for entry = 1, #value do
                result[next] = value[entry]
                next = next + 1
            end
        else
            result[next] = value
            next = next + 1
        end
    end
    return result
end
function arrays.push(array, value)
    if value == nil then error("Cannot append nil to a dense Kumi array", 2) end
    local next = #array + 1
    array[next] = value
    return next
end

local function arrayForEach(array, effect)
    for index = 1, #array do effect(array[index], index - 1, array) end
end
function arrays.pop(array)
    local last = #array
    if last == 0 then return end
    local value = array[last]
    array[last] = nil
    return value
end

function arrays.write(array, offset, value)
    if type(offset) ~= "number" or offset < 0 or offset > #array or offset % 1 ~= 0 or value == nil then
        error("Cannot create a hole in a dense Kumi array", 2)
    end
    array[offset + 1] = value
end

function arrays.trim(array, length)
    local previous = #array
    if type(length) ~= "number" or length < 0 or length > previous or length % 1 ~= 0 then
        error("Dense Kumi arrays can only shrink by changing length", 2)
    end
    for index = previous, length + 1, -1 do array[index] = nil end
end
