use crate::native_ir::SignalFactory;

pub fn emit(ir: SignalFactory) -> String {
    // Missing current falls through the non-value branch of __index.
    // A first write to that slot falls through to rawset in __newindex.
    format!(
        r#"-- kumi-native-1 / SignalFactoryV2 / {source}
local module = {{}}
function module.createSignalFactory(track, notify, makeDependency)
    local meta = {{}}
    meta.__index = function(cell, key)
        if key == "value" then
            track(cell.observers)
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
        notify(cell.observers)
    end
    return {{
        create = function(initial, equals)
            if equals == nil then equals = true end
            local cell = {{
                current = initial,
                equals = equals,
                observers = makeDependency(),
            }}
            return (setmetatable(cell, meta))
        end,
        owns = function(value)
            return getmetatable(value) == meta
        end,
    }}
end
return module
"#,
        source = ir.source_hash
    )
}
