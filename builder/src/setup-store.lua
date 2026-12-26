local function setupStoreView(fields, refs, cells)
    return setmetatable(fields, {
        __index = function(_, key)
            local source = refs[key]
            if source ~= nil then return source.value end
        end,
        __newindex = function(store, key, value)
            local cell = cells[key]
            if cell ~= nil then
                cell.value = value
            elseif refs[key] ~= nil then
                error("Cannot assign computed store field " .. tostring(key), 2)
            else
                rawset(store, key, value)
            end
        end,
    })
end
