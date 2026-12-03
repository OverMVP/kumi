-- A class without accessors, whose ancestors have none either, indexes its methods table directly: a method call is
-- a table lookup and a field write is a raw write. Accessors need the functions below.
local function plainPrototype(prototype)
    return prototype ~= nil and type(prototype.__index) == "table"
end

local function baseIndex(base, self, key)
    local index = base.__index
    if type(index) == "table" then return index[key] end
    return index(self, key)
end

local function baseNewIndex(base, self, key, value)
    local write = base.__newindex
    if write then write(self, key, value) else rawset(self, key, value) end
end

local classPrototype = function(methods, getters, setters, base)
    local plain = next(getters) == nil and next(setters) == nil
    if base then
        local ancestors = { [base] = true }
        if base.kumiAncestors then
            for ancestor in pairs(base.kumiAncestors) do ancestors[ancestor] = true end
        end
        -- The methods table inherits the base methods through its metatable (see classValue).
        if plain and plainPrototype(base) then return { kumiAncestors = ancestors, __index = methods } end
        return {
            kumiAncestors = ancestors,
            __index = function(self, key)
                local getter = getters[key]
                if getter then return (getter(self)) end
                local method = rawget(methods, key)
                if method ~= nil or setters[key] ~= nil then return method end
                return baseIndex(base, self, key)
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
                    baseNewIndex(base, self, key, value)
                end
            end,
        }
    end
    if plain then return { __index = methods } end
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
