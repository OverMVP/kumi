local function wowReadable(value)
    local secret = issecretvalue
    if secret ~= nil and secret(value) == true then return nil end
    return value
end

local function wowReadableSecond(_, value)
    local secret = issecretvalue
    if secret ~= nil and secret(value) == true then return nil end
    return value
end

local function wowReadableThird(_, _, value)
    local secret = issecretvalue
    if secret ~= nil and secret(value) == true then return nil end
    return value
end

local function wowOptionalReadable(read, ...)
    if read == nil then return nil end
    return wowReadable((read(...)))
end
