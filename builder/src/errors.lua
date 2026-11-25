local errorMeta = {}

function errorMeta.__tostring(value)
    local name = value.name
    local message = value.message
    if message ~= "" then return name .. ": " .. message end
    return name
end

local function createError(message)
    local stack
    if debug and debug.traceback then stack = debug.traceback("", 2):sub(2) end
    if message == nil then message = "" end
    return setmetatable({ name = "Error", message = message, stack = stack }, errorMeta)
end
