use crate::native_ir::SignalFactory;

pub fn emit(ir: SignalFactory) -> String {
    // The array part holds the current value and a custom comparison. The hash part has room for exactly four keys:
    // `version`, `subs`, `subsTail` and `value`. Lua 5.1 inserts a missing key before it calls __newindex, so every
    // written cell gains a nil `value` key; reserving it keeps the first write from rehashing the cell. The equality
    // rule is the metatable, so the default identity rule takes no slot. Reading `value` falls through to __index, and
    // the first write to a missing field falls through to rawset in __newindex.
    format!(
        r#"-- kumi-native-1 / SignalFactoryV5 / {source}
local module = {{}}
function module.createSignalFactory(track, notify, makeDependency)
    local function index(cell, key)
        if key == "value" then
            track(cell)
            return cell[1]
        end
        return nil
    end
    local identity = {{ __index = index }}
    identity.__newindex = function(cell, key, next)
        if key ~= "value" then
            rawset(cell, key, next)
            return
        end
        if next == cell[1] then return end
        cell[1] = next
        notify(cell, false)
    end
    local always = {{ __index = index }}
    always.__newindex = function(cell, key, next)
        if key ~= "value" then
            rawset(cell, key, next)
            return
        end
        cell[1] = next
        notify(cell, true)
    end
    local custom = {{ __index = index }}
    custom.__newindex = function(cell, key, next)
        if key ~= "value" then
            rawset(cell, key, next)
            return
        end
        if cell[2](cell[1], next) then return end
        cell[1] = next
        notify(cell, false)
    end
    local rules = {{ [identity] = true, [always] = true, [custom] = true }}
    local function unchanged(rule, cell, next)
        if rule == identity then return next == cell[1] end
        if rule == always then return false end
        return cell[2](cell[1], next)
    end
    return {{
        create = function(initial, equals)
            -- The cell is its own dependency: the graph links live in subs, subsTail and version.
            if equals == nil or equals == true then
                return (setmetatable({{ initial, version = 0, subs = nil, subsTail = nil, value = nil }}, identity))
            end
            if equals == false then
                return (setmetatable({{ initial, version = 0, subs = nil, subsTail = nil, value = nil }}, always))
            end
            return (setmetatable({{ initial, equals, version = 0, subs = nil, subsTail = nil, value = nil }}, custom))
        end,
        owns = function(value)
            local owner = getmetatable(value)
            if owner == nil then return false end
            return rules[owner] == true or type(owner) == "table" and rules[rawget(owner, "signal")] == true
        end,
        guard = function(cell, before)
            local rule = getmetatable(cell)
            if rule == nil or rules[rule] ~= true then return nil end
            local guarded = {{
                signal = rule,
                __index = index,
                __newindex = function(signal, key, next)
                    if key ~= "value" then
                        rawset(signal, key, next)
                        return
                    end
                    if unchanged(rule, signal, next) then return end
                    before(next)
                    signal[1] = next
                    notify(signal, rule == always)
                end,
            }}
            setmetatable(cell, guarded)
            return {{
                peek = function() return cell[1] end,
                detach = function()
                    if getmetatable(cell) == guarded then setmetatable(cell, rule) end
                end,
            }}
        end,
    }}
end
return module
"#,
        source = ir.source_hash
    )
}
