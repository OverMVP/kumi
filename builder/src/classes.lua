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

local classPrototypes = setmetatable({}, { __mode = "k" })

local function classValue(construct, prototype, methods, statics, name)
    local class = setmetatable(statics, { __call = function(_, ...) return construct(...) end })
    class.name = name
    class.prototype = methods
    methods.constructor = class
    classPrototypes[class] = prototype
    return class
end

local function constructClass(class, ...)
    if not classPrototypes[class] then error("Expected a compiled Kumi class", 2) end
    return class(...)
end

local function classInstance(value, class)
    return type(value) == "table" and getmetatable(value) == classPrototypes[class]
end
