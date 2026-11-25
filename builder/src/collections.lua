local collections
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
        -- Iteration that has yielded the old tail can see a later insertion.
        if self.cursors then
            for cursor in pairs(self.cursors) do
                if cursor.pending == nil then cursor.pending = entry end
            end
        end
        return self
    end

    local function delete(self, key)
        local index = keyOf(key)
        local entry = self.entries[index]
        if not entry then return false end

        local previous, following = entry.previous, entry.following
        if previous then previous.following = following else self.head = following end
        if following then following.previous = previous else self.tail = previous end
        if self.cursors then
            for cursor in pairs(self.cursors) do
                if cursor.pending == entry then cursor.pending = following end
            end
        end
        self.entries[index] = nil
        self.size = self.size - 1
        return true
    end

    local function clear(self)
        self.entries, self.head, self.tail, self.size = {}, nil, nil, 0
        if self.cursors then
            for cursor in pairs(self.cursors) do cursor.pending = nil end
        end
    end

    local map = { __index = { get = get, has = has, set = put, delete = delete, clear = clear } }
    local set = { __index = { has = has, add = put, delete = delete, clear = clear } }

    local function step(cursor)
        local entry = cursor.pending
        if not entry then
            cursor.owner.cursors[cursor] = nil
            return
        end
        cursor.pending = entry.following
        return entry, entry.key, entry.value
    end

    collections = {
        map = function() return setmetatable({ size = 0, entries = {} }, map) end,
        set = function() return setmetatable({ size = 0, entries = {} }, set) end,
        snapshot = function(owner)
            local values, entry = {}, owner.head
            while entry do
                if entry.key == nil then error("Cannot spread nil into a dense Kumi array", 2) end
                values[#values + 1] = entry.key
                entry = entry.following
            end
            return values
        end,
        iterate = function(owner)
            if not owner.cursors then owner.cursors = setmetatable({}, weakKeys) end
            local cursor = { owner = owner, pending = owner.head }
            owner.cursors[cursor] = true
            return step, cursor
        end,
    }
end
