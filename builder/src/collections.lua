do
    local nilKey, nanKey = {}, {}
    local weakKeys = { __mode = "k" }

    local function keyOf(value)
        if value == nil then return nilKey end
        if type(value) == "number" and value ~= value then return nanKey end
        return value
    end

    local function has(self, key)
        return self.entries[keyOf(key)] ~= nil
    end

    local function get(self, key)
        local entry = self.entries[keyOf(key)]
        if entry then return entry.value end
    end

    local function put(self, key, value)
        local index = keyOf(key)
        local existing = self.entries[index]
        if existing then
            existing.value = value
            return self
        end

        local tail = self.tail
        local entry = { key = key, value = value, previous = tail }
        if tail then tail.following = entry else self.head = entry end
        self.tail = entry
        self.entries[index] = entry
        self.size = self.size + 1
        return self
    end

    local function delete(self, key)
        local index = keyOf(key)
        local entry = self.entries[index]
        if not entry then return false end

        local previous, following = entry.previous, entry.following
        if previous then previous.following = following else self.head = following end
        if following then following.previous = previous else self.tail = previous end
        -- The entry keeps its links, so an iteration standing on it can step back to a live neighbour.
        entry.removed = true
        self.entries[index] = nil
        self.size = self.size - 1
        return true
    end

    local function clear(self)
        local entry = self.head
        while entry do
            entry.removed = true
            entry = entry.following
        end
        self.entries, self.head, self.tail, self.size = {}, nil, nil, 0
    end

    local map = { __index = { get = get, has = has, set = put, delete = delete, clear = clear } }
    local set = { __index = { has = has, add = put, delete = delete, clear = clear } }

    local nilWeakValue = {}
    local function weakKey(key)
        local kind = type(key)
        return kind == "table" or kind == "function" or kind == "userdata"
    end

    local weakmap = { __index = {
        get = function(self, key)
            if not weakKey(key) then return end
            local value = self.values[key]
            if value ~= nilWeakValue then return value end
        end,
        has = function(self, key)
            return weakKey(key) and self.values[key] ~= nil
        end,
        set = function(self, key, value)
            if not weakKey(key) then error("WeakMap key must have identity", 2) end
            if value == nil then value = nilWeakValue end
            self.values[key] = value
            return self
        end,
        delete = function(self, key)
            if not weakKey(key) or self.values[key] == nil then return false end
            self.values[key] = nil
            return true
        end,
    } }

    -- Stateless iteration: the loop's control value is the entry itself, so a loop allocates nothing. An entry
    -- deleted during the loop steps back to the nearest live predecessor; entries added later are reached because
    -- the next entry is read only when the loop asks for it.
    local function advance(owner, entry)
        local following
        if entry == nil then
            following = owner.head
        else
            while entry and entry.removed do entry = entry.previous end
            if entry == nil then following = owner.head else following = entry.following end
        end
        if following then return following, following.key, following.value end
    end

    local function nextRecord(iterator)
        local owner = iterator.owner
        if not owner then return end

        local entry = advance(owner, iterator.entry)
        iterator.entry = entry
        if not entry then iterator.owner = nil end
        return entry
    end

    local function stepIterator(iterator)
        local entry = nextRecord(iterator)
        if entry then return entry, entry.key, entry.value end
    end

    local function stepEntry(iterator)
        local entry = nextRecord(iterator)
        if entry then return entry, { entry.key, entry.value } end
    end

    local function nextEntry(iterator)
        local entry = nextRecord(iterator)
        if entry then return { done = false, value = { entry.key, entry.value } } end
        return { done = true }
    end

    collections = {
        map = function() return setmetatable({ size = 0, entries = {} }, map) end,
        set = function() return setmetatable({ size = 0, entries = {} }, set) end,
        weakmap = function() return setmetatable({ values = setmetatable({}, weakKeys) }, weakmap) end,
        snapshot = function(owner, field)
            local values, entry = {}, owner.head
            while entry do
                local value = field == "entry" and { entry.key, entry.value } or entry[field]
                if value == nil then error("Cannot spread nil into a dense Kumi array", 2) end
                values[#values + 1] = value
                entry = entry.following
            end
            return values
        end,
        iterate = function(owner)
            return advance, owner, nil
        end,
        mapToArray = function(owner, mapValue, mapEntries)
            local result, index = {}, 0
            for _, key, value in collections.iterate(owner) do
                local item = key
                if mapEntries then item = { key, value } end
                index = index + 1
                result[index] = mapValue(item, index - 1)
            end
            return result
        end,
        entryIterator = function(owner)
            return { owner = owner, entry = nil, next = nextEntry }
        end,
        iterateEntries = function(iterator) return stepIterator, iterator end,
        iterateEntryRecords = function(iterator) return stepEntry, iterator end,
        values = function(owner)
            if getmetatable(owner) == set then return collections.iterate(owner) end
            return ipairs(owner)
        end,
        copyMap = function(source)
            if getmetatable(source) ~= map then error("Expected a native Kumi Map", 2) end
            local result = collections.map()
            for _, key, value in collections.iterate(source) do put(result, key, value) end
            return result
        end,
        copySet = function(source)
            local result = collections.set()
            for _, value in collections.iterate(source) do put(result, value) end
            return result
        end,
        mapFromArray = function(source)
            local result = collections.map()
            for index = 1, #source do
                local pair = source[index]
                put(result, pair[1], pair[2])
            end
            return result
        end,
        setFromArray = function(source)
            local result = collections.set()
            for index = 1, #source do put(result, source[index]) end
            return result
        end,
        setFromLuaArray = function(source)
            local result = collections.set()
            for _, value in ipairs(source) do put(result, value) end
            return result
        end,
    }
end
