local arrays = {}

function arrays.push(array, value)
    if value == nil then error("Cannot append nil to a dense Kumi array", 2) end
    local next = #array + 1
    array[next] = value
    return next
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
