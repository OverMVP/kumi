local function wowReadable(value)
    local secret = issecretvalue
    if secret ~= nil and secret(value) == true then return nil end
    return value
end
