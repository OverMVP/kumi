use crate::native_ir::SignalFactory;

pub fn emit(ir: SignalFactory) -> String {
    // Missing current falls through the non-value branch of __index.
    // A first write to that slot falls through to rawset in __newindex.
    format!(
        r#"-- kumi-native-1 / SignalFactoryV4 / {source}
local module = {{}}
function module.createSignalFactory(track, notify, makeDependency)
    local meta = {{}}
    meta.__index = function(cell, key)
        if key == "value" then
            track(cell)
            return cell.current
        end
        return nil
    end
    meta.__newindex = function(cell, key, next)
        if key ~= "value" then
            rawset(cell, key, next)
            return
        end
        local current = cell.current
        local equals = cell.equals
        if equals == true then
            if next == current then return end
        elseif equals ~= false and equals(current, next) then
            return
        end
        cell.current = next
        notify(cell, equals == false)
    end
    return {{
        create = function(initial, equals)
            if equals == nil then equals = true end
            -- The cell is its own dependency: the graph links live in subs, subsTail and version.
            local cell = {{
                current = initial,
                equals = equals,
                subs = nil,
                subsTail = nil,
                version = 0,
            }}
            return (setmetatable(cell, meta))
        end,
        owns = function(value)
            local owner = getmetatable(value)
            return owner == meta or type(owner) == "table" and rawget(owner, "signal") == meta
        end,
        guard = function(cell, before)
            if getmetatable(cell) ~= meta then return nil end
            local guarded = {{
                signal = meta,
                __index = meta.__index,
                __newindex = function(signal, key, next)
                    if key ~= "value" then
                        rawset(signal, key, next)
                        return
                    end
                    local current = signal.current
                    local equals = signal.equals
                    if equals == true then
                        if next == current then return end
                    elseif equals ~= false and equals(current, next) then
                        return
                    end
                    before(next)
                    signal.current = next
                    notify(signal, equals == false)
                end,
            }}
            setmetatable(cell, guarded)
            return {{
                peek = function() return cell.current end,
                detach = function()
                    if getmetatable(cell) == guarded then setmetatable(cell, meta) end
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
