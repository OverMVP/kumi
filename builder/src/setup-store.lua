local function setupStoreView(fields, accessors)
    return setmetatable(fields, {
        __index = function(_, key)
            local accessor = accessors[key]
            if accessor ~= nil then return (accessor.get()) end
        end,
        __newindex = function(store, key, value)
            local accessor = accessors[key]
            if accessor == nil then
                rawset(store, key, value)
                return
            end
            local write = accessor.set
            if write == nil then error("Cannot assign readonly store field " .. tostring(key), 2) end
            write(value)
        end,
    })
end
