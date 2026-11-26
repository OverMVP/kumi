local classPrototype = function(methods, getters, setters, base)
    if base then
        local ancestors = { [base] = true }
        if base.kumiAncestors then
            for ancestor in pairs(base.kumiAncestors) do ancestors[ancestor] = true end
        end
        return {
            kumiAncestors = ancestors,
            __index = function(self, key)
                local getter = getters[key]
                if getter then return (getter(self)) end
                local method = rawget(methods, key)
                if method ~= nil or setters[key] ~= nil then return method end
                return base.__index(self, key)
            end,
            __newindex = function(self, key, value)
                local setter = setters[key]
                if setter then
                    setter(self, value)
                elseif getters[key] then
                    error("Cannot assign to the read-only property " .. key, 2)
                elseif rawget(methods, key) ~= nil then
                    rawset(self, key, value)
                else
                    base.__newindex(self, key, value)
                end
            end,
        }
    end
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

local function classValue(construct, prototype, methods, statics, name, base)
    local class = setmetatable(statics, { __call = function(_, ...) return construct(nil, ...) end, __index = base })
    class.name = name
    class.prototype = methods
    methods.constructor = class
    if base then setmetatable(methods, { __index = base.prototype }) end
    prototype.kumiConstruct = construct
    prototype.kumiClass = class
    classPrototypes[class] = prototype
    return class
end

local function constructClass(class, ...)
    if not classPrototypes[class] then error("Expected a compiled Kumi class", 2) end
    return class(...)
end

local function classInstance(value, class)
    if type(value) ~= "table" then return false end
    local expected = classPrototypes[class]
    if expected == nil then return false end
    local actual = getmetatable(value)
    if actual == expected then return true end
    if type(actual) ~= "table" or classPrototypes[rawget(actual, "kumiClass")] ~= actual then return false end
    local ancestors = actual.kumiAncestors
    return ancestors ~= nil and ancestors[expected] == true
end
