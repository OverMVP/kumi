local arrays = {}

local function isLuaArray(value)
    return type(value) == "table" and (value[1] ~= nil or next(value) == nil)
end

local function arrayOffset(offset, length, default)
    if offset == nil then return default end
    if offset ~= offset then return 0 end
    if offset < 0 then return math.max(0, length + math.ceil(offset)) end
    return math.min(length, math.floor(offset))
end

local function arrayIncludes(array, expected, offset)
    local length = #array
    local start = offset ~= nil and arrayOffset(offset, length, 0) or 0
    for index = start + 1, length do
        local item = array[index]
        if rawequal(item, expected) or item ~= item and expected ~= expected then return true end
    end
    return false
end

local function arrayIndexOf(array, expected, offset)
    local length = #array
    local start = offset ~= nil and arrayOffset(offset, length, 0) or 0
    for index = start + 1, length do
        if rawequal(array[index], expected) then return index - 1 end
    end
    return -1
end

local function arraySlice(array, start, stop)
    local length = #array
    local result = {}
    local first = arrayOffset(start, length, 0)
    for index = first + 1, arrayOffset(stop, length, length) do result[index - first] = array[index] end
    return result
end

local function arrayFromLength(length, map)
    local result = {}
    if length ~= length or length <= 0 then return result end
    if length >= 4294967296 then error("Invalid array length", 2) end
    for index = 1, math.floor(length) do result[index] = map(nil, index - 1) end
    return result
end

local function arrayReduce(array, reduce, initial)
    local result = initial
    for index = 1, #array do result = reduce(result, array[index], index - 1, array) end
    return result
end

local function arrayJoin(array, separator)
    local parts = {}
    for index = 1, #array do parts[index] = tostring(array[index]) end
    return table.concat(parts, separator or ",")
end

local function arrayShift(array)
    return table.remove(array, 1)
end

local function arrayReverse(array)
    local length = #array
    for left = 1, math.floor(length / 2) do
        local right = length - left + 1
        array[left], array[right] = array[right], array[left]
    end
    return array
end

local function arrayTakeTail(array, offset)
    local length = #array
    local start = arrayOffset(offset, length, 0)
    local tail = {}
    for index = start + 1, length do tail[#tail + 1] = array[index] end
    for index = length, start + 1, -1 do array[index] = nil end
    return tail
end

local function arraySplice(array, offset, count)
    local removed = {}
    if count == nil or not (count > 0) then return removed end
    local length = #array
    local first = arrayOffset(offset, length, 0)
    local removedCount = math.min(length - first, math.floor(count))
    if removedCount == 0 then return removed end
    for index = 1, removedCount do removed[index] = array[first + index] end
    for index = first + 1, length - removedCount do array[index] = array[index + removedCount] end
    for index = length, length - removedCount + 1, -1 do array[index] = nil end
    return removed
end

local function arraySpliceInsert(array, offset, count, ...)
    local length = #array
    local first = arrayOffset(offset, length, 0)
    local removedCount = count ~= nil and count > 0 and math.min(length - first, math.floor(count)) or 0
    local removed = {}
    for index = 1, removedCount do removed[index] = array[first + index] end
    local insertedCount = select("#", ...)
    local shift = insertedCount - removedCount
    if shift > 0 then
        for index = length, first + removedCount + 1, -1 do array[index + shift] = array[index] end
    elseif shift < 0 then
        for index = first + removedCount + 1, length do array[index + shift] = array[index] end
        for index = length, length + shift + 1, -1 do array[index] = nil end
    end
    for index = 1, insertedCount do array[first + index] = select(index, ...) end
    return removed
end

local function arraySort(array, compare, usesSelf)
    if compare == nil then table.sort(array)
    elseif usesSelf then table.sort(array, function(left, right) return compare(nil, left, right) < 0 end)
    else table.sort(array, function(left, right) return compare(left, right) < 0 end) end
    return array
end

local function arrayEvery(array, test)
    for index = 1, #array do
        if not test(array[index], index - 1, array) then return false end
    end
    return true
end

-- The frontend only passes stable equality operands. Keep the comparison
-- identical to the predicate, including false fields and nil searches.
function arrays.search(array, expected, mode, field)
    for index = 1, #array do
        local item = array[index]
        if item[field] == expected then
            if mode == 0 then return true end
            if mode == 1 then return item end
            return index - 1
        end
    end
    if mode == 0 then return false end
    if mode == 2 then return -1 end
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

local function arrayFilter(array, test)
    local result = {}
    local write = 1
    for index = 1, #array do
        local item = array[index]
        if test(item, index - 1, array) then
            result[write] = item
            write = write + 1
        end
    end
    return result
end

local function arrayFindIndex(array, test)
    for index = 1, #array do
        if test(array[index], index - 1, array) then return index - 1 end
    end
    return -1
end

local function arrayFind(array, test)
    for index = 1, #array do
        local value = array[index]
        if test(value, index - 1, array) then return value end
    end
end

local function arrayAppend(target, source)
    local offset = #target
    for index = 1, #source do target[offset + index] = source[index] end
end

local function arrayConcat(first, ...)
    local result = arraySlice(first)
    for index = 1, select("#", ...) do arrayAppend(result, (select(index, ...))) end
    return result
end

local function arrayPushAll(target, source)
    arrayAppend(target, source)
    return #target
end

local function arrayPushValues(target, ...)
    local offset, count = #target, select("#", ...)
    for index = 1, count do
        local value = select(index, ...)
        if value == nil then error("Cannot append nil to a dense Kumi array", 2) end
        target[offset + index] = value
    end
    return offset + count
end

local function arrayPushSlots(array, ...)
    local offset, count = #array, select("#", ...)
    for index = 1, count do array[offset + index] = select(index, ...) end
    return offset + count
end

local function arrayUnshift(target, ...)
    local length, count = #target, select("#", ...)
    if count == 0 then return length end
    for index = length, 1, -1 do target[index + count] = target[index] end
    for index = 1, count do
        local value = select(index, ...)
        if value == nil then error("Cannot prepend nil to a dense Kumi array", 2) end
        target[index] = value
    end
    return length + count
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
