local classPrototype = function(methods, getters, setters)
    return {
        __index = function(self, key)
            local getter = getters[key]
            if getter then return (getter(self)) end
            return methods[key]
        end,
        __newindex = function(self, key, value)
            local setter = setters[key]
            if setter then
                setter(self, value)
            elseif getters[key] then
                error("Cannot assign to the read-only property " .. key, 2)
            else
                rawset(self, key, value)
            end
        end,
    }
end
