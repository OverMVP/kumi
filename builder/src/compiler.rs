use std::collections::BTreeSet;
use std::fmt::Write;
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};

type Compile<T> = Result<T, Box<dyn std::error::Error>>;

fn quote(value: &str) -> String {
    let mut out = String::from("\"");
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\0'..='\u{001f}' | '\u{007f}' => {
                let _ = write!(out, "\\{:03}", ch as u32);
            }
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

fn decode(value: &str) -> Compile<String> {
    if !value.len().is_multiple_of(2) || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Invalid string in compiler input".into());
    }
    let bytes: Result<Vec<_>, _> = (0..value.len())
        .step_by(2)
        .map(|index| u8::from_str_radix(&value[index..index + 2], 16))
        .collect();
    Ok(String::from_utf8(bytes?)?)
}

fn identifier(name: &str) -> Compile<String> {
    let mut bytes = name.bytes();
    if !matches!(bytes.next(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'_'))
        || !bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    {
        return Err(format!("Invalid identifier in compiler input: {name:?}").into());
    }
    Ok(format!("v_{name}"))
}

fn parameters(names: &[&str], receiver: bool, indent: usize) -> Compile<(String, String)> {
    let mut formal = Vec::new();
    if receiver {
        formal.push("self".into());
    }
    let mut prologue = String::new();
    for (index, name) in names.iter().enumerate() {
        if name.starts_with("direct-rest:") {
            if index + 1 != names.len() {
                return Err("Rest parameter must be last".into());
            }
            formal.push("...".into());
            continue;
        }
        let forwarded = name.strip_prefix("forwarded-rest:");
        if let Some(rest) = forwarded.or_else(|| name.strip_prefix("rest:")) {
            if index + 1 != names.len() {
                return Err("Rest parameter must be last".into());
            }
            formal.push("...".into());
            let pad = "    ".repeat(indent);
            let rest = identifier(rest)?;
            writeln!(prologue, "{pad}local {rest} = {{...}}")?;
            if forwarded.is_some() {
                writeln!(prologue, "{pad}local {rest}_count = select(\"#\", ...)")?;
            }
        } else {
            formal.push(identifier(name)?);
        }
    }
    Ok((formal.join(", "), prologue))
}

struct Emitter<'a> {
    records: std::str::Lines<'a>,
    collections: bool,
    arrays: bool,
    classes: bool,
    types: bool,
    numbers: bool,
    wow_reads: bool,
    store_views: bool,
    strings: bool,
    tables: bool,
    errors: bool,
    addon_args: bool,
    addon_locale: bool,
    fragments: bool,
    addon_globals: BTreeSet<&'a str>,
    loop_wrappers: Vec<bool>,
    temporary: usize,
    lift_operands: bool,
}

enum ObjectPart<Value = String> {
    Field(Value, Value),
    Spread { source: Value, mode: SpreadMode },
}

impl ObjectPart<ScalarPlan> {
    fn needs_setup(&self) -> bool {
        match self {
            Self::Field(key, value) => !key.setup.is_empty() || !value.setup.is_empty(),
            Self::Spread { source, .. } => !source.setup.is_empty(),
        }
    }
}

enum SpreadMode {
    Present,
    Nullable,
    Structural,
}

enum ArrayPart {
    Value(String),
    Spread(String),
}

struct ScalarPlan {
    setup: String,
    value: String,
}

impl ScalarPlan {
    fn inline(value: String) -> Self {
        Self {
            setup: String::new(),
            value,
        }
    }

    fn write_nested_setup(&self, out: &mut String) -> Compile<()> {
        for line in self.setup.lines() {
            writeln!(out, "    {line}")?;
        }
        Ok(())
    }
}

impl<'a> Emitter<'a> {
    /// A point in the record stream to come back to after a lookahead. Flags an expression sets on the way only add
    /// runtime helpers, so rewinding keeps the output correct.
    fn position(&self) -> std::str::Lines<'a> {
        self.records.clone()
    }

    fn rewind(&mut self, position: std::str::Lines<'a>) {
        self.records = position;
    }

    fn record(&mut self) -> Compile<(&'a str, Vec<&'a str>)> {
        let mut parts = self
            .records
            .next()
            .ok_or("Unexpected end of compiler input")?
            .split('\t');
        let tag = parts.next().ok_or("Missing compiler instruction")?;
        Ok((tag, parts.collect()))
    }

    fn expression(&mut self, indent: usize) -> Compile<String> {
        let (tag, args) = self.record()?;
        let pad = "    ".repeat(indent);
        match (tag, args.as_slice()) {
            ("literal", [value @ ("true" | "false" | "nil")]) => Ok((*value).into()),
            ("literal", ["nan"]) => Ok("(0/0)".into()),
            ("literal", ["-inf"]) => Ok("(-math.huge)".into()),
            ("error-value", []) => {
                self.errors = true;
                Ok(format!("createError({})", self.expression(indent)?))
            }
            (
                "addon-global",
                [name @ ("addonName" | "addonTable" | "addonApp" | "addonLocale" | "addonUi"
                | "addonArgs")],
            ) => {
                self.addon_args |= *name == "addonArgs";
                self.addon_locale |= *name == "addonLocale";
                if self.fragments {
                    self.addon_globals.insert(name);
                }
                Ok((*name).into())
            }
            ("number", [value]) if value.parse::<f64>().is_ok_and(f64::is_finite) => {
                Ok((*value).into())
            }
            ("string", [value]) => Ok(quote(&decode(value)?)),
            ("template", [count, head]) => self.template(count.parse()?, head, indent),
            ("host-global", [name]) => {
                identifier(name)?;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("tostring" | "math.huge" | "math.floor" | "math.ceil" | "math.abs"
                | "math.sqrt" | "math.atan2" | "math.pi" | "math.sin" | "math.cos"
                | "math.tan" | "math.atan" | "math.random" | "math.exp" | "math.log"
                | "math.pow" | "string.lower" | "string.upper")],
            ) => Ok((*name).into()),
            ("global", [name @ "setupStoreView"]) => {
                self.store_views = true;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("wowReadable" | "wowReadableSecond" | "wowReadableThird" | "wowOptionalReadable")],
            ) => {
                self.wow_reads = true;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("numberFinite" | "numberNaN" | "numberInteger" | "numberMin" | "numberMax"
                | "numberMin2" | "numberMax2" | "numberValue" | "numberRound" | "numberFixed")],
            ) => {
                self.numbers = true;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("isLuaArray" | "arrayIncludes" | "arrayIndexOf" | "arrayJoin"
                | "arraySlice" | "arrayTakeTail" | "arraySplice" | "arraySpliceInsert"
                | "arraySort" | "arrayEvery" | "arraySome" | "arrayForEach" | "arrayMap"
                | "arrayFilter" | "arrayFind" | "arrayFindIndex" | "arrayFlatMap"
                | "arrayPushAll" | "arrayPushValues" | "arrayPushSlots" | "arrayFromLength"
                | "arrayConcat" | "arrayUnshift" | "arrayReduce" | "arrayPop"
                | "arrayShift" | "arrayReverse")],
            ) => {
                self.arrays = true;
                Ok(if *name == "arrayPop" {
                    "arrays.pop"
                } else {
                    name
                }
                .into())
            }
            (
                "global",
                [name @ ("copyFields"
                | "copyAllFields"
                | "copyStructuralSources"
                | "objectFromEntries"
                | "tableHas")],
            ) => {
                self.tables = true;
                Ok((*name).into())
            }
            ("global", ["constructClass"]) => {
                self.classes = true;
                Ok("constructClass".into())
            }
            (
                "global",
                [name @ ("byteCharAt" | "byteCharCodeAt" | "byteEndsWith" | "byteStartsWith"
                | "byteIndexOf" | "byteIncludes" | "byteSlice" | "byteSplit" | "byteTrim"
                | "byteSubstring" | "byteReplace" | "byteAt" | "byteTrimEnd" | "byteRepeat")],
            ) => {
                self.strings = true;
                Ok((*name).into())
            }
            ("collection", [kind @ ("map" | "set" | "weakmap")]) => {
                self.collections = true;
                Ok(format!("collections.{kind}()"))
            }
            (
                "collection-init",
                [kind
                @ ("copyMap" | "copySet" | "mapFromArray" | "setFromArray" | "setFromLuaArray")],
            ) => {
                self.collections = true;
                Ok(format!("collections.{kind}({})", self.expression(indent)?))
            }
            ("collection-snapshot", [field @ ("key" | "value" | "entry")]) => {
                self.collections = true;
                Ok(format!(
                    "collections.snapshot({}, {field:?})",
                    self.expression(indent)?,
                ))
            }
            ("map-collection", [kind @ ("map" | "set")]) => {
                self.collections = true;
                let source = self.expression(indent)?;
                let mapper = self.expression(indent)?;
                let pairs = *kind == "map";
                Ok(format!(
                    "collections.mapToArray({source}, {mapper}, {pairs})"
                ))
            }
            ("map-entry-iterator", []) => {
                self.collections = true;
                Ok(format!(
                    "collections.entryIterator({})",
                    self.expression(indent)?
                ))
            }
            ("type-of", []) => {
                self.types = true;
                Ok(format!("valueType({})", self.expression(indent)?))
            }
            (
                "primitive-type-test",
                [op @ ("==" | "~="), kind @ ("boolean" | "number" | "string" | "nil")],
            ) => {
                let value = self.expression(indent)?;
                Ok(format!("(type(({value})) {op} {kind:?})"))
            }
            ("byte-substring", [first]) => {
                let start = first.parse::<i32>()?;
                let value = self.expression(indent)?;
                Ok(format!("(({value}):sub({start}))"))
            }
            ("byte-substring", [first, last]) => {
                let start = first.parse::<i32>()?;
                let end = last.parse::<i32>()?;
                let value = self.expression(indent)?;
                Ok(format!("(({value}):sub({start}, {end}))"))
            }
            ("instance-of", []) => {
                self.classes = true;
                Ok(format!(
                    "classInstance({}, {})",
                    self.expression(indent)?,
                    self.expression(indent)?
                ))
            }
            ("ref", [name]) => identifier(name),
            ("self", []) => Ok("self".into()),
            ("property", [key]) => Ok(format!(
                "({})[{}]",
                self.expression(indent)?,
                quote(&decode(key)?)
            )),
            ("has-property", [key]) => Ok(format!(
                "(({})[{}] ~= nil)",
                self.expression(indent)?,
                quote(&decode(key)?)
            )),
            ("optional-property", [key]) => {
                let receiver = self.expression(indent)?;
                let key = quote(&decode(key)?);
                if simple_name(&receiver) {
                    Ok(format!("({receiver} and {receiver}[{key}])"))
                } else {
                    self.tables = true;
                    Ok(format!("fieldOf({receiver}, {key})"))
                }
            }
            ("array-index", []) => {
                let array = self.expression(indent)?;
                let index = self.expression(indent)?;
                Ok(format!("({array})[({index}) + 1]"))
            }
            ("table-index", []) => {
                let target = self.expression(indent)?;
                let key = self.expression(indent)?;
                Ok(format!("({target})[{key}]"))
            }
            ("raw-table" | "optional-raw-table", [operation]) => {
                let source = self.expression(indent)?;
                let optional = tag == "optional-raw-table";
                let target = if optional { "guardedTarget" } else { &source };
                let value = match *operation {
                    "length" => format!("(#{target})"),
                    "isEmpty" => format!("(next({target}) == nil)"),
                    "get" | "has" => {
                        let key = self.expression(indent)?;
                        let value = format!("({target})[{key}]");
                        if *operation == "has" {
                            format!("({value} ~= nil)")
                        } else {
                            value
                        }
                    }
                    "set" | "add" | "delete" => {
                        let key = self.expression(indent)?;
                        let (value, result) = match *operation {
                            "set" => (self.expression(indent)?, "nil"),
                            "add" => ("true".into(), "nil"),
                            _ => ("nil".into(), "true"),
                        };
                        format!("(function() local target = {target}; local key = {key}; target[key] = {value}; return {result} end)()")
                    }
                    _ => return Err("Unknown Lua table operation".into()),
                };
                if optional {
                    Ok(format!("(function(guardedTarget) if guardedTarget ~= nil then return {value} end; return nil end)({source})"))
                } else {
                    Ok(value)
                }
            }
            ("optional-index" | "optional-array-index", []) => {
                let target = self.expression(indent)?;
                let mut key = self.expression(indent)?;
                let stable_key = simple_name(&key) || simple_literal(&key);
                if tag == "optional-array-index" {
                    key = format!("({key}) + 1");
                }
                if stable_key && simple_name(&target) {
                    return Ok(format!("({target} and {target}[{key}])"));
                }
                Ok(format!("(function(indexedTarget) if indexedTarget ~= nil then return indexedTarget[{key}] end end)({target})"))
            }
            ("object-keys", []) => {
                self.tables = true;
                Ok(format!("objectKeys({})", self.expression(indent)?))
            }
            ("object-entries", []) => {
                self.tables = true;
                Ok(format!("objectEntries({})", self.expression(indent)?))
            }
            ("object-values", []) => {
                self.tables = true;
                Ok(format!("objectValues({})", self.expression(indent)?))
            }
            ("object-descriptor", []) => {
                self.tables = true;
                Ok(format!(
                    "objectDescriptor({}, {})",
                    self.expression(indent)?,
                    self.expression(indent)?
                ))
            }
            ("array-length" | "string-length", []) => {
                Ok(format!("(#({}))", self.expression(indent)?))
            }
            ("optional-length", []) => Ok(format!(
                "(function() local target = {}; if target ~= nil then return #target end; return nil end)()",
                self.expression(indent)?
            )),
            ("update-local", [operator @ ("+" | "-"), result @ ("old" | "new"), name]) => {
                let name = identifier(name)?;
                Ok(update_number("", &name, operator, result))
            }
            ("update-property", [operator @ ("+" | "-"), result @ ("old" | "new"), key]) => {
                let target = self.expression(indent)?;
                let property = format!("target[{}]", quote(&decode(key)?));
                Ok(update_number(
                    &format!("local target = {target}; "),
                    &property,
                    operator,
                    result,
                ))
            }
            ("update-index", [operator @ ("+" | "-"), result @ ("old" | "new")]) => {
                let target = self.expression(indent)?;
                let key = self.expression(indent)?;
                Ok(update_number(
                    &format!("local target = {target}; local key = {key}; "),
                    "target[key]",
                    operator,
                    result,
                ))
            }
            ("assignment", []) => self.assignment(indent, None),
            ("nullish-assignment", []) => self.assignment(indent, Some("??")),
            ("logical-assignment", [mode @ ("or" | "and")]) => self.assignment(indent, Some(mode)),
            ("compound", [operator @ ("+" | "-" | "*" | "/" | "^" | "..")]) => {
                self.assignment(indent, Some(operator))
            }
            (
                "call"
                | "method"
                | "method-index"
                | "optional-call"
                | "optional-intrinsic"
                | "optional-member-call"
                | "optional-chain"
                | "array-push"
                | "array-pop",
                _,
            ) => Ok(format!("({})", self.call(tag, &args, indent)?)),
            ("multi-array", []) => {
                let (tag, arguments) = self.record()?;
                if !matches!(tag, "call" | "method" | "method-index") {
                    return Err("Expected a native call to capture multiple values".into());
                }
                Ok(format!("{{ {} }}", self.call(tag, &arguments, indent)?))
            }
            ("multi-slot", [index]) => {
                let index: usize = index.parse()?;
                let (tag, arguments) = self.record()?;
                if !matches!(tag, "call" | "method" | "method-index") || index == 0 {
                    return Err("Expected a native call and a positive result index".into());
                }
                let source = self.call(tag, &arguments, indent)?;
                if index == 1 {
                    Ok(format!("({source})"))
                } else {
                    Ok(format!("(select({index}, {source}))"))
                }
            }
            ("object", [count]) => self.object(count.parse()?, indent),
            ("array", [count]) => self.array(count.parse()?, indent),
            ("array-copy", []) => Ok(format!("{{ unpack({}) }}", self.expression(indent)?)),
            (
                "arrow"
                | "arrow-receiver"
                | "object-method"
                | "named-arrow"
                | "named-object-method",
                names,
            ) => {
                let (name, names) = if tag.starts_with("named-") {
                    let [name, names @ ..] = names else {
                        return Err("Expected a named function binding".into());
                    };
                    (Some(identifier(name)?), names)
                } else {
                    (None, names)
                };
                let (mut names, prologue) =
                    parameters(names, tag.ends_with("object-method"), indent + 1)?;
                if tag == "arrow-receiver" {
                    names.insert_str(
                        0,
                        if names.is_empty() {
                            "ignoredReceiver"
                        } else {
                            "ignoredReceiver, "
                        },
                    );
                }
                let function = format!(
                    "function({names})\n{prologue}{}{pad}end",
                    self.block(indent + 1)?
                );
                Ok(match name {
                    Some(name) => format!(
                        "(function() local {name}; {name} = {function}; return {name} end)()"
                    ),
                    None => function,
                })
            }
            ("select", []) => {
                let condition = self.expression(indent)?;
                let then_value = self.expression(indent)?;
                let else_value = self.expression(indent)?;
                Ok(format!("(function() if {condition} then return {then_value} else return {else_value} end end)()"))
            }
            // The frontend proved the second branch is never nil or false: swap the branches around `not`.
            ("select-else-truthy", []) => {
                let condition = self.expression(indent)?;
                let then_value = self.expression(indent)?;
                let else_value = self.expression(indent)?;
                Ok(format!("((not ({condition})) and ({else_value}) or ({then_value}))"))
            }
            // The frontend proved the first branch is never nil or false, so `and`/`or` keeps lazy evaluation.
            ("select-truthy", []) => {
                let condition = self.expression(indent)?;
                let then_value = self.expression(indent)?;
                let else_value = self.expression(indent)?;
                Ok(format!("(({condition}) and ({then_value}) or ({else_value}))"))
            }
            ("nullish", []) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                if simple_name(&right) || simple_literal(&right) || matches!(right.as_str(), "true" | "false" | "nil") {
                    self.tables = true;
                    return Ok(format!("nullishOr({left}, {right})"));
                }
                Ok(format!("(function() local value = {left}; if value == nil then return {right} end; return value end)()"))
            }
            ("nullish-or", []) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                Ok(format!("(({left}) or ({right}))"))
            }
            ("not", []) => Ok(format!("(not {})", self.expression(indent)?)),
            ("negate", []) => Ok(format!("(-({}))", self.expression(indent)?)),
            ("binary", ["%"]) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                Ok(format!("math.fmod({left}, {right})"))
            }
            ("lua-modulo", []) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                Ok(format!("({left} % {right})"))
            }
            (
                "binary",
                [operator @ ("==" | "~=" | "+" | "-" | "*" | "^" | "/" | "<" | "<=" | ">" | ">="
                | ".." | "and" | "or")],
            ) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                Ok(format!("({left} {operator} {right})"))
            }
            _ => Err(format!("Unknown compiler expression '{tag}'").into()),
        }
    }

    fn template(&mut self, count: usize, head: &str, indent: usize) -> Compile<String> {
        let mut parts = vec![quote(&decode(head)?)];
        for _ in 0..count {
            let (tag, fields) = self.record()?;
            let ("template-part", [mode @ ("string" | "scalar"), tail]) = (tag, fields.as_slice())
            else {
                return Err("Invalid template part".into());
            };
            let value = self.expression(indent)?;
            parts.push(if *mode == "string" {
                format!("({value})")
            } else {
                format!("tostring({value})")
            });
            parts.push(quote(&decode(tail)?));
        }
        Ok(format!("({})", parts.join(" .. ")))
    }

    fn array(&mut self, count: usize, indent: usize) -> Compile<String> {
        let mut parts = Vec::with_capacity(count);
        let mut mixed = false;
        for index in 0..count {
            if self.records.clone().next() == Some("spread-array") {
                self.records.next();
                parts.push(ArrayPart::Spread(self.expression(indent)?));
                mixed |= index + 1 != count;
            } else {
                parts.push(ArrayPart::Value(self.expression(indent)?));
            }
        }
        if !mixed {
            let entries = parts
                .into_iter()
                .map(|part| match part {
                    ArrayPart::Value(value) => value,
                    ArrayPart::Spread(source) => format!("unpack({source})"),
                })
                .collect::<Vec<_>>();
            return Ok(format!("{{ {} }}", entries.join(", ")));
        }
        self.arrays = true;
        let mut out = String::from("(function() local values = {}; ");
        for part in parts {
            match part {
                ArrayPart::Value(value) => write!(out, "values[#values + 1] = {value}; ")?,
                ArrayPart::Spread(source) => write!(out, "arrayAppend(values, {source}); ")?,
            }
        }
        out.push_str("return values end)()");
        Ok(out)
    }

    fn object(&mut self, count: usize, indent: usize) -> Compile<String> {
        let mut parts = Vec::with_capacity(count);
        let mut spread = false;
        for _ in 0..count {
            let (tag, args) = self.record()?;
            match (tag, args.as_slice()) {
                ("field", [key]) => parts.push(ObjectPart::Field(
                    quote(&decode(key)?),
                    self.expression(indent)?,
                )),
                ("computed-field", []) => parts.push(ObjectPart::Field(
                    self.expression(indent)?,
                    self.expression(indent)?,
                )),
                ("spread-fields", [mode @ ("present" | "nullable" | "structural")]) => {
                    spread = true;
                    parts.push(ObjectPart::Spread {
                        source: self.expression(indent)?,
                        mode: match *mode {
                            "present" => SpreadMode::Present,
                            "nullable" => SpreadMode::Nullable,
                            _ => SpreadMode::Structural,
                        },
                    });
                }
                _ => return Err("Expected object field".into()),
            }
        }
        self.render_object(parts, spread)
    }

    fn render_object(&mut self, parts: Vec<ObjectPart>, spread: bool) -> Compile<String> {
        if !spread {
            let fields = parts
                .into_iter()
                .map(|part| match part {
                    ObjectPart::Field(key, value) => format!("[{key}] = {value}"),
                    ObjectPart::Spread { .. } => unreachable!(),
                })
                .collect::<Vec<_>>();
            return Ok(format!("{{ {} }}", fields.join(", ")));
        }
        self.tables = true;
        if let [ObjectPart::Spread {
            source,
            mode: SpreadMode::Present,
        }] = parts.as_slice()
        {
            return Ok(format!("copyFields({{}}, {source})"));
        }
        // Leading fields start the table; each later part wraps it in a helper call. Lua evaluates the arguments left
        // to right, so the parts keep their source order, and later parts overwrite earlier keys as a spread does.
        let mut parts = parts.into_iter().peekable();
        let mut leading = Vec::new();
        while let Some(ObjectPart::Field(..)) = parts.peek() {
            if let Some(ObjectPart::Field(key, value)) = parts.next() {
                leading.push(format!("[{key}] = {value}"));
            }
        }
        let mut out = if leading.is_empty() { "{}".to_string() } else { format!("{{ {} }}", leading.join(", ")) };
        for part in parts {
            out = match part {
                ObjectPart::Field(key, value) => format!("setField({out}, {key}, {value})"),
                ObjectPart::Spread { source, mode } => match mode {
                    SpreadMode::Present => format!("copyFields({out}, {source})"),
                    SpreadMode::Nullable => format!("copyNullableFields({out}, {source})"),
                    SpreadMode::Structural => format!("copyStructuralFields({out}, {source})"),
                },
            };
        }
        Ok(out)
    }

    /// Lower an assignment or `++`/`--` whose value is discarded into a plain Lua statement.
    fn effect_statement(&mut self, indent: usize) -> Compile<String> {
        let (tag, args) = self.record()?;
        match (tag, args.as_slice()) {
            ("update-local", [operator @ ("+" | "-"), "old" | "new", name]) => {
                let name = identifier(name)?;
                Ok(format!("{name} = {name} {operator} 1"))
            }
            ("update-property", [operator @ ("+" | "-"), "old" | "new", key]) => {
                let target = self.expression(indent)?;
                let key = quote(&decode(key)?);
                Ok(format!(
                    "do local target = {target}; target[{key}] = target[{key}] {operator} 1 end"
                ))
            }
            ("update-index", [operator @ ("+" | "-"), "old" | "new"]) => {
                let target = self.expression(indent)?;
                let key = self.expression(indent)?;
                Ok(format!("do local target = {target}; local key = {key}; target[key] = target[key] {operator} 1 end"))
            }
            ("assignment", []) => self.assignment_statement(indent, None),
            ("nullish-assignment", []) => self.assignment_statement(indent, Some("??")),
            ("logical-assignment", [mode @ ("or" | "and")]) => {
                self.assignment_statement(indent, Some(mode))
            }
            ("compound", [operator @ ("+" | "-" | "*" | "/" | "^" | "..")]) => {
                self.assignment_statement(indent, Some(operator))
            }
            _ => Err(format!("Unexpected discarded assignment: {tag}").into()),
        }
    }

    fn assignment_target(&mut self, indent: usize) -> Compile<(String, String)> {
        let (kind, fields) = self.record()?;
        let mut setup = String::new();
        let target = match (kind, fields.as_slice()) {
            ("target-local", [name]) => identifier(name)?,
            ("target-property", [key]) => {
                write!(setup, "local target = {}; ", self.expression(indent)?)?;
                format!("target[{}]", quote(&decode(key)?))
            }
            ("target-index" | "target-array-index", []) => {
                let target = self.expression(indent)?;
                let key = self.expression(indent)?;
                let key = if kind == "target-array-index" {
                    format!("({key}) + 1")
                } else {
                    key
                };
                write!(setup, "local target = {target}; local key = {key}; ")?;
                "target[key]".into()
            }
            _ => return Err("Invalid assignment target".into()),
        };
        Ok((setup, target))
    }

    fn assignment_statement(&mut self, indent: usize, compound: Option<&str>) -> Compile<String> {
        let (setup, target) = self.assignment_target(indent)?;
        let value = self.expression(indent)?;
        let assign = match compound {
            None => format!("{target} = {value}"),
            Some("??") => {
                format!("local current = {target}; if current == nil then {target} = {value} end")
            }
            Some("or") => {
                format!("local current = {target}; if not current then {target} = {value} end")
            }
            Some("and") => {
                format!("local current = {target}; if current then {target} = {value} end")
            }
            Some(operator) => {
                format!("local current = {target}; {target} = current {operator} ({value})")
            }
        };
        Ok(if setup.is_empty() && compound.is_none() {
            assign
        } else {
            format!("do {setup}{assign} end")
        })
    }

    fn assignment(&mut self, indent: usize, compound: Option<&str>) -> Compile<String> {
        let (kind, fields) = self.record()?;
        let mut setup = String::new();
        let target = match (kind, fields.as_slice()) {
            ("target-local", [name]) => identifier(name)?,
            ("target-property", [key]) => {
                write!(setup, "local target = {}; ", self.expression(indent)?)?;
                format!("target[{}]", quote(&decode(key)?))
            }
            ("target-index" | "target-array-index", []) => {
                let target = self.expression(indent)?;
                let key = self.expression(indent)?;
                let key = if kind == "target-array-index" {
                    format!("({key}) + 1")
                } else {
                    key
                };
                write!(setup, "local target = {target}; local key = {key}; ")?;
                "target[key]".into()
            }
            _ => return Err("Invalid assignment target".into()),
        };
        let value = self.expression(indent)?;
        let guard = match compound {
            Some("??") => Some("current ~= nil"),
            Some("or") => Some("current"),
            Some("and") => Some("not current"),
            _ => None,
        };
        let rhs = if let Some(guard) = guard {
            write!(
                setup,
                "local current = {target}; if {guard} then return current end; "
            )?;
            value
        } else if let Some(operator) = compound {
            write!(setup, "local current = {target}; ")?;
            format!("current {operator} ({value})")
        } else {
            value
        };
        Ok(format!(
            "(function() {setup}local result = {rhs}; {target} = result; return result end)()"
        ))
    }

    fn call(&mut self, tag: &str, args: &[&str], indent: usize) -> Compile<String> {
        if let ("optional-intrinsic", [count]) = (tag, args) {
            let callback = self.expression(indent)?;
            let target = self.expression(indent)?;
            let mut arguments = vec!["value".into()];
            arguments.extend(self.arguments(count.parse()?, indent)?);
            return Ok(format!("(function() local value = {target}; if value ~= nil then return ({callback}({})) end; return nil end)()", arguments.join(", ")));
        }
        if let ("optional-chain", [steps]) = (tag, args) {
            return self.optional_chain(steps.parse()?, indent);
        }
        if matches!((tag, args), ("array-push" | "array-pop", [])) {
            self.arrays = true;
            let array = self.expression(indent)?;
            return if tag == "array-push" {
                Ok(format!(
                    "arrays.push({array}, {})",
                    self.expression(indent)?
                ))
            } else {
                Ok(format!("arrays.pop({array})"))
            };
        }
        if matches!(tag, "optional-call" | "optional-member-call") {
            if let Some(direct) = self.direct_optional_call(tag, args, indent)? {
                return Ok(direct);
            }
            let (setup, call) = self.optional_call(tag, args, indent, "return nil")?;
            return Ok(format!("(function() {setup}return ({call}) end)()"));
        }
        if let ("method-index", [count]) = (tag, args) {
            let receiver = self.expression(indent)?;
            let key = self.expression(indent)?;
            let mut arguments = self.arguments(count.parse()?, indent)?;
            arguments.insert(0, "target".into());
            return Ok(format!(
                "(function(target, key) return target[key]({}) end)({receiver}, {key})",
                arguments.join(", ")
            ));
        }
        let (count, method) = match (tag, args) {
            ("call", [count]) => (*count, None),
            ("method", [count, key]) => (*count, Some(decode(key)?)),
            _ => return Err("Expected a call instruction".into()),
        };
        let receiver = self.expression(indent)?;
        let arguments = self.arguments(count.parse()?, indent)?.join(", ");
        if let Some(method) = method {
            validate_method(&method)?;
            Ok(format!("({receiver}):{method}({arguments})"))
        } else {
            Ok(format!("({receiver})({arguments})"))
        }
    }

    /// An optional call on a simple path needs no closure: the path is read again instead of cached in a local.
    /// Only a binding can be read again after the guard. Member lookups may invoke getters.
    fn direct_optional_call(&mut self, tag: &str, fields: &[&str], indent: usize) -> Compile<Option<String>> {
        let checkpoint = self.position();
        match (tag, fields) {
            ("optional-call", [count]) => {
                let callback = self.expression(indent)?;
                if !simple_name(&callback) {
                    self.rewind(checkpoint);
                    return Ok(None);
                }
                let args = self.arguments(count.parse()?, indent)?.join(", ");
                Ok(Some(format!("({callback} and {callback}({args}))")))
            }
            (
                "optional-member-call",
                [count, key, convention @ ("self" | "free"), "receiver"],
            ) => {
                let receiver = self.expression(indent)?;
                if !simple_name(&receiver) {
                    self.rewind(checkpoint);
                    return Ok(None);
                }
                let member = format!("{receiver}[{}]", quote(&decode(key)?));
                let mut args = self.arguments(count.parse()?, indent)?;
                if *convention == "self" {
                    args.insert(0, receiver.clone());
                }
                Ok(Some(format!("({receiver} and {member}({}))", args.join(", "))))
            }
            _ => Ok(None),
        }
    }

    fn optional_call(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
        exit: &str,
    ) -> Compile<(String, String)> {
        let mut setup = String::new();
        let (count, self_argument) = match (tag, fields) {
            ("optional-call", [count]) => {
                let callback = self.expression(indent)?;
                write!(setup, "local optionalCallback = {callback}; if optionalCallback == nil then {exit} end; ")?;
                (*count, false)
            }
            (
                "optional-member-call",
                [count, key, convention @ ("self" | "free"), mode @ ("receiver" | "member" | "both")],
            ) => {
                let receiver = self.expression(indent)?;
                write!(setup, "local optionalReceiver = {receiver}; ")?;
                if *mode != "member" {
                    write!(setup, "if optionalReceiver == nil then {exit} end; ")?;
                }
                write!(
                    setup,
                    "local optionalCallback = optionalReceiver[{}]; ",
                    quote(&decode(key)?)
                )?;
                if *mode != "receiver" {
                    write!(setup, "if optionalCallback == nil then {exit} end; ")?;
                }
                (*count, *convention == "self")
            }
            _ => return Err("Invalid optional call".into()),
        };
        let mut args = self.arguments(count.parse()?, indent)?;
        if self_argument {
            args.insert(0, "optionalReceiver".into());
        }
        Ok((setup, format!("optionalCallback({})", args.join(", "))))
    }

    fn optional_chain(&mut self, steps: usize, indent: usize) -> Compile<String> {
        let start = self.position();
        let target = self.expression(indent)?;
        if simple_name(&target) {
            if let Some(direct) = self.direct_optional_chain(&target, steps, indent)? {
                return Ok(direct);
            }
        }
        self.rewind(start);
        self.optional_chain_closure(steps, indent)
    }

    /// A guard on the initial binding can use `and`. Any later guard must save the preceding lookup or call.
    fn direct_optional_chain(&mut self, target: &str, steps: usize, indent: usize) -> Compile<Option<String>> {
        let checkpoint = self.position();
        let mut path = target.to_string();
        let mut guarded = false;
        for index in 0..steps {
            let (tag, args) = self.record()?;
            if args.first() == Some(&"1") {
                if index != 0 {
                    self.rewind(checkpoint);
                    return Ok(None);
                }
                guarded = true;
            }
            match (tag, args.as_slice()) {
                ("chain-field", ["0" | "1", key]) => {
                    path = format!("{path}[{}]", quote(&decode(key)?));
                }
                ("chain-index", ["0" | "1", kind @ ("array" | "table")]) => {
                    let key = self.expression(indent)?;
                    if !(simple_name(&key) || simple_literal(&key)) {
                        self.rewind(checkpoint);
                        return Ok(None);
                    }
                    path = if *kind == "array" { format!("{path}[({key}) + 1]") } else { format!("{path}[{key}]") };
                }
                ("chain-call", ["0" | "1", count]) => {
                    let args = self.arguments(count.parse()?, indent)?.join(", ");
                    path = format!("({path}({args}))");
                }
                ("chain-member", ["0" | "1", guard @ ("0" | "1"), convention @ ("self" | "free"), count, key]) => {
                    if *guard == "1" || (*convention == "self" && index != 0) {
                        self.rewind(checkpoint);
                        return Ok(None);
                    }
                    let member = format!("{path}[{}]", quote(&decode(key)?));
                    let mut args = self.arguments(count.parse()?, indent)?;
                    if *convention == "self" {
                        args.insert(0, path.clone());
                    }
                    path = format!("({member}({}))", args.join(", "));
                }
                _ => {
                    self.rewind(checkpoint);
                    return Ok(None);
                }
            }
        }
        if guarded {
            path = format!("({target} and {path})");
        }
        Ok(Some(path))
    }

    fn optional_chain_steps(&mut self, steps: usize, indent: usize, exit: &str) -> Compile<String> {
        let target = self.expression(indent)?;
        let mut out = format!("local target = {target}; ");
        for _ in 0..steps {
            let (tag, args) = self.record()?;
            if args.first() == Some(&"1") {
                write!(out, "if target == nil then {exit} end; ")?;
            }
            match (tag, args.as_slice()) {
                ("chain-field", ["0" | "1", key]) => {
                    write!(out, "target = target[{}]; ", quote(&decode(key)?))?;
                }
                ("chain-length", ["0" | "1"]) => out.push_str("target = #target; "),
                ("chain-index", ["0" | "1", kind]) => {
                    let key = self.chain_index(kind, indent)?;
                    write!(out, "target = target[{key}]; ")?;
                }
                ("chain-call", ["0" | "1", count]) => {
                    let args = self.arguments(count.parse()?, indent)?.join(", ");
                    write!(out, "target = (target({args})); ")?;
                }
                ("chain-intrinsic", ["0" | "1", count]) => {
                    let callback = self.expression(indent)?;
                    let mut args = vec!["target".into()];
                    args.extend(self.arguments(count.parse()?, indent)?);
                    write!(out, "target = ({callback}({})); ", args.join(", "))?;
                }
                (
                    "chain-member" | "chain-index-call",
                    ["0" | "1", guard @ ("0" | "1"), convention @ ("self" | "free"), count, key],
                ) => {
                    let key = if tag == "chain-member" {
                        quote(&decode(key)?)
                    } else {
                        self.chain_index(key, indent)?
                    };
                    write!(out, "local callback = target[{key}]; ")?;
                    if *guard == "1" {
                        write!(out, "if callback == nil then {exit} end; ")?;
                    }
                    let mut args = self.arguments(count.parse()?, indent)?;
                    if *convention == "self" {
                        args.insert(0, "target".into());
                    }
                    write!(out, "target = (callback({})); ", args.join(", "))?;
                }
                _ => return Err("Invalid native optional chain step".into()),
            }
        }
        Ok(out)
    }

    fn optional_chain_closure(&mut self, steps: usize, indent: usize) -> Compile<String> {
        let body = self.optional_chain_steps(steps, indent, "return nil")?;
        Ok(format!("(function() {body}return target end)()"))
    }

    /// An optional chain that is a whole statement value: closure-free when the path allows, otherwise a `repeat`
    /// block that breaks out on a missing step.
    fn optional_chain_value(&mut self, steps: usize, indent: usize, out: &mut String, target: Option<&str>) -> Compile<()> {
        let pad = "    ".repeat(indent);
        let start = self.position();
        let base = self.expression(indent)?;
        if simple_name(&base) {
            if let Some(direct) = self.direct_optional_chain(&base, steps, indent)? {
                match target {
                    Some(target) => writeln!(out, "{pad}{target} = {direct}")?,
                    None => writeln!(out, "{pad}do return {direct} end")?,
                }
                return Ok(());
            }
        }
        self.rewind(start);
        match target {
            Some(target) => {
                let body = self.optional_chain_steps(steps, indent + 1, "break")?;
                writeln!(out, "{pad}do local optionalResult; repeat {body}optionalResult = target until true; {target} = optionalResult end")?;
            }
            None => {
                let body = self.optional_chain_steps(steps, indent + 1, "return nil")?;
                writeln!(out, "{pad}do {body}return target end")?;
            }
        }
        Ok(())
    }

    fn chain_index(&mut self, kind: &str, indent: usize) -> Compile<String> {
        let key = self.expression(indent)?;
        match kind {
            "array" => Ok(format!("({key}) + 1")),
            "table" => Ok(key),
            _ => Err("Invalid native chain index kind".into()),
        }
    }

    fn arguments(&mut self, count: usize, indent: usize) -> Compile<Vec<String>> {
        let mut arguments = Vec::new();
        let mut packed = false;
        for index in 0..count {
            let next = self.records.clone().next().unwrap_or_default();
            if matches!(next, "spread-array" | "spread-native" | "spread-varargs")
                || next.starts_with("spread-rest\t")
            {
                packed |= index + 1 != count;
                let (tag, fields) = self.record()?;
                let spread = match (tag, fields.as_slice()) {
                    ("spread-array", []) => format!("unpack({})", self.expression(indent)?),
                    ("spread-native", []) => {
                        let (call, operands) = self.record()?;
                        if !matches!(call, "call" | "method" | "method-index") {
                            return Err("Expected a call for forwarded Lua results".into());
                        }
                        self.call(call, &operands, indent)?
                    }
                    ("spread-rest", [binding]) => {
                        let name = identifier(binding)?;
                        format!("unpack({name}, 1, {name}_count)")
                    }
                    ("spread-varargs", []) if !packed => "...".into(),
                    _ => return Err("Invalid spread instruction".into()),
                };
                arguments.push((spread, true));
            } else {
                arguments.push((self.expression(indent)?, false));
            }
        }
        if !packed {
            return Ok(arguments.into_iter().map(|(value, _)| value).collect());
        }
        let mut spread = String::from(
            "(function() local slots, size = {}, 0; local function append(...) \
             local count = select('#', ...); for index = 1, count do slots[size + index] = select(index, ...) end; \
             size = size + count end; ",
        );
        for (value, expands) in arguments {
            if expands {
                write!(spread, "append({value}); ")?;
            } else {
                write!(spread, "append(({value})); ")?;
            }
        }
        spread.push_str("return unpack(slots, 1, size) end)()");
        Ok(vec![spread])
    }

    fn temporary(&mut self) -> String {
        self.temporary += 1;
        format!(
            "{}{number}",
            crate::lua_upvalues::LIFTED_OPERAND_PREFIX,
            number = self.temporary
        )
    }

    fn save_operand(&mut self, setup: &mut String, value: &str, indent: usize) -> Compile<String> {
        let name = self.temporary();
        let pad = "    ".repeat(indent);
        writeln!(setup, "{pad}local {name} = {value}")?;
        Ok(name)
    }

    /// Evaluate each argument once, before any statements needed by later arguments. A tail spread keeps its arity.
    fn ordered_operands(
        &mut self,
        setup: &mut String,
        operands: Vec<ScalarPlan>,
        indent: usize,
    ) -> Compile<Vec<String>> {
        let last_setup = operands
            .iter()
            .rposition(|operand| !operand.setup.is_empty());
        let mut values = Vec::with_capacity(operands.len());
        for (index, operand) in operands.into_iter().enumerate() {
            setup.push_str(&operand.setup);
            if last_setup.is_some_and(|last| index < last) {
                values.push(self.save_operand(setup, &operand.value, indent)?);
            } else {
                values.push(operand.value);
            }
        }
        Ok(values)
    }

    fn plan_arguments(&mut self, count: usize, indent: usize) -> Compile<Vec<ScalarPlan>> {
        let start = self.position();
        let mut arguments = Vec::new();
        for index in 0..count {
            if matches!(
                self.next_opcode(),
                Some("spread-array" | "spread-native" | "spread-varargs" | "spread-rest")
            ) {
                if index + 1 == count {
                    arguments.extend(
                        self.arguments(1, indent)?
                            .into_iter()
                            .map(ScalarPlan::inline),
                    );
                    break;
                }
                // The existing packer snapshots and expands interior spreads in source order.
                self.rewind(start);
                return Ok(self
                    .arguments(count, indent)?
                    .into_iter()
                    .map(ScalarPlan::inline)
                    .collect());
            }
            arguments.push(self.plan_scalar(indent)?);
        }
        Ok(arguments)
    }

    fn plan_call(&mut self, tag: &str, fields: &[&str], indent: usize) -> Compile<ScalarPlan> {
        let (count, method) = match (tag, fields) {
            ("call" | "method-index", [count]) => (*count, None),
            ("method", [count, key]) => {
                let method = decode(key)?;
                validate_method(&method)?;
                (*count, Some(method))
            }
            _ => return Err("Expected a call instruction".into()),
        };
        let receiver = self.plan_scalar(indent)?;
        let key = if tag == "method-index" {
            Some(self.plan_scalar(indent)?)
        } else {
            None
        };
        let arguments = self.plan_arguments(count.parse()?, indent)?;
        let mut setup = receiver.setup;
        if key.is_none() && arguments.iter().all(|argument| argument.setup.is_empty()) {
            let arguments = arguments
                .into_iter()
                .map(|operand| operand.value)
                .collect::<Vec<_>>()
                .join(", ");
            let receiver = receiver.value;
            let value = match method {
                Some(method) => format!("({receiver}):{method}({arguments})"),
                None => format!("({receiver})({arguments})"),
            };
            return Ok(ScalarPlan { setup, value });
        }

        let receiver = self.save_operand(&mut setup, &receiver.value, indent)?;
        let is_method = key.is_some() || method.is_some();
        let callback = if let Some(key) = key {
            setup.push_str(&key.setup);
            self.save_operand(&mut setup, &format!("{receiver}[{}]", key.value), indent)?
        } else if let Some(method) = method {
            self.save_operand(
                &mut setup,
                &format!("{receiver}[{}]", quote(&method)),
                indent,
            )?
        } else {
            receiver.clone()
        };
        let mut arguments = self.ordered_operands(&mut setup, arguments, indent)?;
        if is_method {
            arguments.insert(0, receiver);
        }
        Ok(ScalarPlan {
            setup,
            value: format!("{callback}({})", arguments.join(", ")),
        })
    }

    fn plan_object(&mut self, count: usize, indent: usize) -> Compile<ScalarPlan> {
        let mut parts = Vec::with_capacity(count);
        let mut spread = false;
        for _ in 0..count {
            let (tag, args) = self.record()?;
            let part = match (tag, args.as_slice()) {
                ("field", [key]) => ObjectPart::Field(
                    ScalarPlan::inline(quote(&decode(key)?)),
                    self.plan_scalar(indent)?,
                ),
                ("computed-field", []) => {
                    ObjectPart::Field(self.plan_scalar(indent)?, self.plan_scalar(indent)?)
                }
                ("spread-fields", [mode @ ("present" | "nullable" | "structural")]) => {
                    spread = true;
                    ObjectPart::Spread {
                        source: self.plan_scalar(indent)?,
                        mode: match *mode {
                            "present" => SpreadMode::Present,
                            "nullable" => SpreadMode::Nullable,
                            _ => SpreadMode::Structural,
                        },
                    }
                }
                _ => return Err("Expected object field".into()),
            };
            parts.push(part);
        }
        if !parts.iter().any(ObjectPart::needs_setup) {
            let parts = parts
                .into_iter()
                .map(|part| match part {
                    ObjectPart::Field(key, value) => ObjectPart::Field(key.value, value.value),
                    ObjectPart::Spread { source, mode } => ObjectPart::Spread {
                        source: source.value,
                        mode,
                    },
                })
                .collect();
            return Ok(ScalarPlan::inline(self.render_object(parts, spread)?));
        }
        let pad = "    ".repeat(indent);
        let mut setup = String::new();
        let table = self.save_operand(&mut setup, "{}", indent)?;
        for part in parts {
            let scoped = part.needs_setup();
            if scoped {
                writeln!(setup, "{pad}do")?;
            }
            match part {
                ObjectPart::Field(key, value) => {
                    setup.push_str(&key.setup);
                    let key = if value.setup.is_empty() || simple_literal(&key.value) {
                        key.value
                    } else {
                        self.save_operand(&mut setup, &key.value, indent)?
                    };
                    setup.push_str(&value.setup);
                    writeln!(setup, "{pad}{table}[{key}] = {}", value.value)?;
                }
                ObjectPart::Spread { source, mode } => {
                    self.tables = true;
                    let helper = match mode {
                        SpreadMode::Present => "copyFields",
                        SpreadMode::Nullable => "copyNullableFields",
                        SpreadMode::Structural => "copyStructuralFields",
                    };
                    setup.push_str(&source.setup);
                    writeln!(setup, "{pad}{helper}({table}, {})", source.value)?;
                }
            }
            if scoped {
                writeln!(setup, "{pad}end")?;
            }
        }
        Ok(ScalarPlan {
            setup,
            value: table,
        })
    }

    /// Only statement-capable contexts ask for this plan; short-circuit operands keep their own boundaries.
    fn plan_scalar(&mut self, indent: usize) -> Compile<ScalarPlan> {
        if !self.lift_operands {
            return Ok(ScalarPlan::inline(self.expression(indent)?));
        }
        match self.next_opcode() {
            Some("call" | "method" | "method-index") => {
                let (tag, args) = self.record()?;
                let mut plan = self.plan_call(tag, &args, indent)?;
                plan.value = format!("({})", plan.value);
                Ok(plan)
            }
            Some("object") => {
                let (_, args) = self.record()?;
                let [count] = args.as_slice() else {
                    return Err("Invalid object field count".into());
                };
                self.plan_object(count.parse()?, indent)
            }
            _ if self.has_scalar_branch() => {
                let start = self.position();
                let fallback = self.expression(indent)?;
                if !fallback.trim_start_matches('(').starts_with("function(") {
                    return Ok(ScalarPlan::inline(fallback));
                }
                self.rewind(start);
                let pad = "    ".repeat(indent);
                let value = self.temporary();
                let mut setup = format!("{pad}local {value}\n");
                self.scalar_value(indent, &mut setup, Some(&value))?;
                Ok(ScalarPlan { setup, value })
            }
            _ => Ok(ScalarPlan::inline(self.expression(indent)?)),
        }
    }

    fn has_scalar_branch(&self) -> bool {
        matches!(
            self.next_opcode(),
            Some("nullish" | "select" | "optional-call" | "optional-member-call" | "optional-chain")
        )
    }

    fn can_plan_scalar(&self) -> bool {
        self.lift_operands
            && matches!(
                self.next_opcode(),
                Some("call" | "method" | "method-index" | "object")
            )
    }

    fn next_opcode(&self) -> Option<&str> {
        self.records.clone().next()?.split('\t').next()
    }

    fn scalar_value(
        &mut self,
        indent: usize,
        out: &mut String,
        target: Option<&str>,
    ) -> Compile<()> {
        let pad = "    ".repeat(indent);
        let write_value = |out: &mut String, pad: &str, value: &str| match target {
            Some(target) => writeln!(out, "{pad}{target} = {value}"),
            None => writeln!(out, "{pad}do return {value} end"),
        };
        match self.next_opcode() {
            Some("nullish") => {
                self.records.next();
                let left = self.expression(indent + 1)?;
                writeln!(out, "{pad}do")?;
                writeln!(out, "{pad}    local value = {left}")?;
                writeln!(out, "{pad}    if value == nil then")?;
                self.scalar_value(indent + 2, out, target)?;
                writeln!(out, "{pad}    else")?;
                write_value(out, &format!("{pad}        "), "value")?;
                writeln!(out, "{pad}    end")?;
                writeln!(out, "{pad}end")?;
            }
            Some("select") => {
                self.records.next();
                let condition = self.expression(indent)?;
                writeln!(out, "{pad}if {condition} then")?;
                self.scalar_value(indent + 1, out, target)?;
                writeln!(out, "{pad}else")?;
                self.scalar_value(indent + 1, out, target)?;
                writeln!(out, "{pad}end")?;
            }
            Some("optional-call" | "optional-member-call") => {
                let (tag, fields) = self.record()?;
                match target {
                    Some(target) => {
                        let (setup, call) =
                            self.optional_call(tag, &fields, indent + 1, "break")?;
                        writeln!(out, "{pad}do local optionalResult; repeat {setup}optionalResult = ({call}) until true; {target} = optionalResult end")?;
                    }
                    None => {
                        let (setup, call) =
                            self.optional_call(tag, &fields, indent + 1, "return nil")?;
                        writeln!(out, "{pad}do {setup}return ({call}) end")?;
                    }
                }
            }
            Some("optional-chain") => {
                let (_, fields) = self.record()?;
                let [steps] = fields.as_slice() else {
                    return Err("Invalid native optional chain".into());
                };
                self.optional_chain_value(steps.parse()?, indent, out, target)?;
            }
            _ => {
                let plan = self.plan_scalar(indent)?;
                if plan.setup.is_empty() {
                    write_value(out, &pad, &plan.value)?;
                } else {
                    writeln!(out, "{pad}do")?;
                    plan.write_nested_setup(out)?;
                    write_value(out, &format!("{pad}    "), &plan.value)?;
                    writeln!(out, "{pad}end")?;
                }
            }
        }
        Ok(())
    }

    fn block(&mut self, indent: usize) -> Compile<String> {
        let ("block", args) = self.record()? else {
            return Err("Expected statement block".into());
        };
        let [count] = args.as_slice() else {
            return Err("Invalid statement count".into());
        };
        let pad = "    ".repeat(indent);
        let mut out = String::new();
        for _ in 0..count.parse::<usize>()? {
            let (tag, args) = self.record()?;
            match (tag, args.as_slice()) {
                ("return", []) => {
                    self.scalar_value(indent, &mut out, None)?;
                }
                ("raise", []) => {
                    writeln!(out, "{pad}error({}, 0)", self.expression(indent)?)?;
                }
                ("try-exit", []) => writeln!(out, "{pad}do return true end")?,
                ("try-return", []) => {
                    writeln!(out, "{pad}do return true, {} end", self.expression(indent)?)?;
                }
                (
                    "try",
                    [catch @ ("0" | "1"), binding, finally @ ("0" | "1"), returns @ ("0" | "1" | "2"), parent @ ("0" | "1")],
                ) => {
                    let result_binding = if *returns == "2" { ", result" } else { "" };
                    writeln!(
                        out,
                        "{pad}do\n{pad}    local passed, failure{result_binding} = pcall(function()"
                    )?;
                    out.push_str(&self.block(indent + 2)?);
                    writeln!(out, "{pad}    end)")?;
                    if *catch == "1" {
                        writeln!(out, "{pad}    if not passed then\n{pad}        passed, failure{result_binding} = pcall(function()")?;
                        if *binding != "-" {
                            writeln!(
                                out,
                                "{pad}            local {} = failure",
                                identifier(binding)?
                            )?;
                        }
                        out.push_str(&self.block(indent + 3)?);
                        writeln!(out, "{pad}        end)\n{pad}    end")?;
                    }
                    if *finally == "1" {
                        writeln!(out, "{pad}    do")?;
                        out.push_str(&self.block(indent + 2)?);
                        writeln!(out, "{pad}    end")?;
                    }
                    writeln!(out, "{pad}    if not passed then error(failure, 0) end")?;
                    if *returns != "0" {
                        let result = match (*parent, *returns) {
                            ("1", "2") => "true, result",
                            ("1", _) => "true",
                            (_, "2") => "result",
                            _ => "nil",
                        };
                        writeln!(out, "{pad}    if failure == true then return {result} end")?;
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("return-multi", [count]) => {
                    let values = self.arguments(count.parse()?, indent)?.join(", ");
                    if values.is_empty() {
                        writeln!(out, "{pad}do return end")?;
                    } else {
                        writeln!(out, "{pad}do return {values} end")?;
                    }
                }
                ("return-wow-reveal", [value]) => {
                    let value = identifier(value)?;
                    writeln!(out, "{pad}do")?;
                    writeln!(out, "{pad}    local secret = issecretvalue")?;
                    writeln!(
                        out,
                        "{pad}    if secret ~= nil and secret({value}) == true then return nil end"
                    )?;
                    writeln!(out, "{pad}    return {value}\n{pad}end")?;
                }
                ("return-native", []) => {
                    let (tag, arguments) = self.record()?;
                    if !matches!(tag, "call" | "method" | "method-index") {
                        return Err("Expected a native call to forward multiple values".into());
                    }
                    let values = self.call(tag, &arguments, indent)?;
                    writeln!(out, "{pad}do return {values} end")?;
                }
                ("predeclare-locals", names) if (1..=190).contains(&names.len()) => {
                    let names = names
                        .iter()
                        .map(|name| identifier(name))
                        .collect::<Compile<Vec<_>>>()?;
                    writeln!(out, "{pad}local {}", names.join(", "))?;
                }
                ("local", [name]) if !self.has_scalar_branch() => {
                    let name = identifier(name)?;
                    let plan = self.plan_scalar(indent)?;
                    if plan.setup.is_empty() {
                        writeln!(out, "{pad}local {name} = {}", plan.value)?;
                    } else {
                        writeln!(out, "{pad}local {name}\n{pad}do")?;
                        plan.write_nested_setup(&mut out)?;
                        writeln!(out, "{pad}    {name} = {}\n{pad}end", plan.value)?;
                    }
                }
                ("local" | "local-initializer", [name]) => {
                    let name = identifier(name)?;
                    writeln!(out, "{pad}local {name}")?;
                    self.scalar_value(indent, &mut out, Some(&name))?;
                }
                ("object-local" | "object-binding", [rest, fields @ ..])
                    if fields.len().is_multiple_of(2) && (!fields.is_empty() || *rest != "-") =>
                {
                    let (pairs, _) = fields.as_chunks::<2>();
                    let bindings = pairs
                        .iter()
                        .map(|field| {
                            let name = field[0].strip_suffix(":default");
                            Ok((
                                identifier(name.unwrap_or(field[0]))?,
                                quote(&decode(field[1])?),
                                name.is_some(),
                            ))
                        })
                        .collect::<Compile<Vec<_>>>()?;
                    let structural = rest.strip_suffix(":structural");
                    let rest = (*rest != "-")
                        .then(|| identifier(structural.unwrap_or(rest)))
                        .transpose()?;
                    let names = bindings
                        .iter()
                        .map(|(name, _, _)| name.as_str())
                        .chain(rest.as_deref())
                        .collect::<Vec<_>>();
                    if tag == "object-local" {
                        writeln!(out, "{pad}local {}", names.join(", "))?;
                    }
                    writeln!(out, "{pad}do")?;
                    writeln!(
                        out,
                        "{pad}    local source = {}",
                        self.expression(indent + 1)?
                    )?;
                    for (name, key, default) in &bindings {
                        writeln!(out, "{pad}    {name} = source[{key}]")?;
                        if *default {
                            let fallback = self.expression(indent + 1)?;
                            writeln!(
                                out,
                                "{pad}    if {name} == nil then {name} = {fallback} end"
                            )?;
                        }
                    }
                    if let Some(rest) = rest {
                        self.tables = true;
                        let skipped = bindings
                            .iter()
                            .map(|(_, key, _)| format!("[{key}] = true"))
                            .collect::<Vec<_>>()
                            .join(", ");
                        let helper = if structural.is_some() {
                            "restStructuralFields"
                        } else {
                            "restFields"
                        };
                        writeln!(out, "{pad}    {rest} = {helper}(source, {{ {skipped} }})")?;
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("pattern-local" | "pattern-binding", names) if !names.is_empty() => {
                    if tag == "pattern-local" {
                        let locals = names
                            .iter()
                            .map(|name| identifier(name))
                            .collect::<Compile<Vec<_>>>()?;
                        writeln!(out, "{pad}local {}", locals.join(", "))?;
                    }
                    writeln!(
                        out,
                        "{pad}do\n{pad}    local source = {}",
                        self.expression(indent + 1)?
                    )?;
                    self.binding_pattern(indent + 1, &mut out)?;
                    writeln!(out, "{pad}end")?;
                }
                ("local-function" | "local-function-self", [name, params @ ..]) => {
                    let name = identifier(name)?;
                    let (params, prologue) =
                        parameters(params, tag == "local-function-self", indent + 1)?;
                    writeln!(out, "{pad}{name} = function({params})")?;
                    out.push_str(&prologue);
                    out.push_str(&self.block(indent + 1)?);
                    writeln!(out, "{pad}end")?;
                }
                ("readable-multi-local" | "readable-multi-binding", names) if !names.is_empty() => {
                    let mut targets = Vec::new();
                    let mut raw = Vec::new();
                    let mut revealed = Vec::new();
                    for (index, name) in names.iter().enumerate() {
                        if *name == "-" {
                            raw.push("_".into());
                        } else {
                            targets.push(identifier(name)?);
                            raw.push(format!("raw{}", index + 1));
                            revealed.push(format!("wowReadable({})", raw[index]));
                        }
                    }
                    if targets.is_empty() {
                        return Err(
                            "A readable Lua tuple requires at least one result binding".into()
                        );
                    }
                    self.wow_reads = true;
                    let (operation, operands) = self.record()?;
                    let values = self.call(operation, &operands, indent + 1)?;
                    let guard = if targets.len() == 1 {
                        let offset = names.iter().position(|name| *name != "-").unwrap_or(0);
                        ["wowReadable", "wowReadableSecond", "wowReadableThird"].get(offset)
                    } else {
                        None
                    };
                    let targets = targets.join(", ");
                    let revealed = revealed.join(", ");
                    if let Some(guard) = guard {
                        let local = if tag == "readable-multi-local" {
                            "local "
                        } else {
                            ""
                        };
                        writeln!(out, "{pad}{local}{targets} = {guard}({values})")?;
                    } else {
                        if tag == "readable-multi-local" {
                            writeln!(out, "{pad}local {targets}")?;
                        }
                        let raw = raw.join(", ");
                        writeln!(out, "{pad}do\n{pad}    local {raw} = {values}\n{pad}    {targets} = {revealed}\n{pad}end")?;
                    }
                }
                ("multi-local" | "multi-binding", names) if !names.is_empty() => {
                    let omitted = names.contains(&"-");
                    let names = names
                        .iter()
                        .map(|name| {
                            if *name == "-" {
                                Ok("_".into())
                            } else {
                                identifier(name)
                            }
                        })
                        .collect::<Compile<Vec<_>>>()?
                        .join(", ");
                    let (operation, operands) = self.record()?;
                    let values = if let ("multi-list", [count]) = (operation, operands.as_slice()) {
                        if *count == "0" {
                            "nil".into()
                        } else {
                            self.arguments(count.parse()?, indent)?.join(", ")
                        }
                    } else {
                        self.call(operation, &operands, indent)?
                    };
                    if tag == "multi-local" {
                        writeln!(out, "{pad}local {names} = {values}")?;
                    } else if omitted {
                        writeln!(out, "{pad}do local _; {names} = {values} end")?;
                    } else {
                        writeln!(out, "{pad}{names} = {values}")?;
                    }
                }
                ("tuple-local" | "tuple-binding", bindings) if !bindings.is_empty() => {
                    let mut names = Vec::new();
                    let mut positions = Vec::new();
                    for (index, binding) in bindings.iter().enumerate() {
                        if *binding == "-" {
                            continue;
                        }
                        let (name, default) = match binding.strip_suffix(":default") {
                            Some(name) => (identifier(name)?, true),
                            None => (identifier(binding)?, false),
                        };
                        names.push(name.clone());
                        positions.push((name, index + 1, default));
                    }
                    if tag == "tuple-local" {
                        writeln!(out, "{pad}local {}", names.join(", "))?;
                    }
                    writeln!(out, "{pad}do")?;
                    writeln!(
                        out,
                        "{pad}    local tuple = {}",
                        self.expression(indent + 1)?
                    )?;
                    for (name, index, default) in positions {
                        writeln!(out, "{pad}    {name} = tuple[{index}]")?;
                        if default {
                            let value = self.expression(indent + 1)?;
                            writeln!(out, "{pad}    if {name} == nil then {name} = {value} end")?;
                        }
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("assign", [name]) => {
                    self.scalar_value(indent, &mut out, Some(&identifier(name)?))?;
                }
                ("nil-assign", [name]) => {
                    let name = identifier(name)?;
                    let value = self.expression(indent + 1)?;
                    writeln!(
                        out,
                        "{pad}if {name} == nil then\n{pad}    {name} = {value}\n{pad}end"
                    )?;
                }
                ("write", [key]) => {
                    let receiver = self.expression(indent + 1)?;
                    let key = quote(&decode(key)?);
                    if self.has_scalar_branch() || self.can_plan_scalar() {
                        writeln!(out, "{pad}do")?;
                        writeln!(out, "{pad}    local target = {receiver}")?;
                        self.scalar_value(indent + 1, &mut out, Some(&format!("target[{key}]")))?;
                        writeln!(out, "{pad}end")?;
                    } else {
                        let value = self.expression(indent + 1)?;
                        writeln!(
                            out,
                            "{pad}do local target = {receiver}; target[{key}] = {value} end"
                        )?;
                    }
                }
                ("table-write", []) => {
                    let target = self.expression(indent + 1)?;
                    let key = self.expression(indent + 1)?;
                    let value = self.expression(indent + 1)?;
                    writeln!(out, "{pad}do local target = {target}; local key = {key}; target[key] = {value} end")?;
                }
                ("lua-array-write", []) => {
                    let target = self.expression(indent + 1)?;
                    let offset = self.expression(indent + 1)?;
                    let value = self.expression(indent + 1)?;
                    writeln!(out, "{pad}do local target = {target}; local index = ({offset}) + 1; target[index] = {value} end")?;
                }
                ("effect", []) => {
                    let (operation, operands) = self.record()?;
                    if matches!(operation, "optional-call" | "optional-member-call") {
                        let (setup, call) =
                            self.optional_call(operation, &operands, indent + 1, "break")?;
                        writeln!(out, "{pad}repeat {setup}{call} until true")?;
                    } else if operation == "optional-chain" {
                        // A closure-free chain is an `and` expression, which Lua does not accept as a statement.
                        let value = self.call(operation, &operands, indent + 1)?;
                        writeln!(out, "{pad}do local _ = {value} end")?;
                    } else if self.lift_operands
                        && matches!(operation, "call" | "method" | "method-index")
                    {
                        let plan = self.plan_call(operation, &operands, indent + 1)?;
                        if plan.setup.is_empty() {
                            writeln!(out, "{pad}do {} end", plan.value)?;
                        } else {
                            writeln!(out, "{pad}do")?;
                            out.push_str(&plan.setup);
                            writeln!(out, "{pad}    do {} end\n{pad}end", plan.value)?;
                        }
                    } else {
                        writeln!(
                            out,
                            "{pad}do {} end",
                            self.call(operation, &operands, indent + 1)?
                        )?;
                    }
                }
                ("effect-value", []) => {
                    // An assignment or update used as a statement needs no closure for its result.
                    let next = self
                        .records
                        .clone()
                        .next()
                        .and_then(|line| line.split('\t').next());
                    let statement = match next {
                        Some(
                            "assignment" | "compound" | "nullish-assignment" | "logical-assignment"
                            | "update-local" | "update-property" | "update-index",
                        ) => self.effect_statement(indent + 1)?,
                        _ => format!("do local ignored = {} end", self.expression(indent + 1)?),
                    };
                    writeln!(out, "{pad}{statement}")?;
                }
                ("array-write" | "array-trim", []) => {
                    self.arrays = true;
                    let array = self.expression(indent + 1)?;
                    writeln!(out, "{pad}do")?;
                    writeln!(out, "{pad}    local target = {array}")?;
                    if tag == "array-write" {
                        let index = self.expression(indent + 1)?;
                        writeln!(out, "{pad}    local offset = {index}")?;
                        let value = self.expression(indent + 1)?;
                        writeln!(out, "{pad}    arrays.write(target, offset, {value})")?;
                    } else {
                        let length = self.expression(indent + 1)?;
                        writeln!(out, "{pad}    arrays.trim(target, {length})")?;
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("for-array" | "for-array-or-set", [mode @ ("0" | "1"), name]) => {
                    let name = identifier(name)?;
                    let source = self.expression(indent)?;
                    let iterator = if tag == "for-array-or-set" {
                        self.collections = true;
                        "collections.values"
                    } else {
                        "ipairs"
                    };
                    writeln!(out, "{pad}for _, {name} in {iterator}({source}) do")?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-native-values" | "for-raw-table", [mode @ ("0" | "1"), names @ ..])
                    if !names.is_empty() =>
                {
                    let names = names
                        .iter()
                        .enumerate()
                        .map(|(index, name)| {
                            if *name == "-" {
                                Ok(format!("ignored{index}"))
                            } else {
                                identifier(name)
                            }
                        })
                        .collect::<Compile<Vec<_>>>()?
                        .join(", ");
                    let iterator = if tag == "for-raw-table" {
                        format!("pairs({})", self.expression(indent)?)
                    } else if self.records.clone().next() == Some("iterator-call") {
                        self.records.next();
                        let (tag, arguments) = self.record()?;
                        if !matches!(tag, "call" | "method" | "method-index") {
                            return Err("Expected a native iterator call".into());
                        }
                        self.call(tag, &arguments, indent)?
                    } else {
                        self.expression(indent)?
                    };
                    writeln!(out, "{pad}for {names} in {iterator} do")?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-array-tuple", [mode @ ("0" | "1"), names @ ..]) => {
                    let source = self.expression(indent)?;
                    writeln!(out, "{pad}for _, tuple in ipairs({source}) do")?;
                    for (index, name) in names.iter().enumerate() {
                        if *name != "-" {
                            let name = identifier(name)?;
                            writeln!(out, "{pad}    local {name} = tuple[{}]", index + 1)?;
                        }
                    }
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-array-entries", [mode @ ("0" | "1"), index, item]) => {
                    let item = if *item == "-" {
                        "ignored_item".into()
                    } else {
                        identifier(item)?
                    };
                    let source = self.expression(indent)?;
                    writeln!(out, "{pad}for index, {item} in ipairs({source}) do")?;
                    if *index != "-" {
                        writeln!(out, "{pad}    local {} = index - 1", identifier(index)?)?;
                    }
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                (
                    "for-collection" | "for-map-entries" | "for-map-entry-record",
                    [mode @ ("0" | "1"), names @ ..],
                ) if (1..=2).contains(&names.len()) => {
                    self.collections = true;
                    let names = names
                        .iter()
                        .enumerate()
                        .map(|(index, name)| {
                            if *name == "-" {
                                Ok(format!("ignored{index}"))
                            } else {
                                identifier(name)
                            }
                        })
                        .collect::<Compile<Vec<_>>>()?
                        .join(", ");
                    let source = self.expression(indent)?;
                    let iterator = match tag {
                        "for-map-entries" => "iterateEntries",
                        "for-map-entry-record" => "iterateEntryRecords",
                        _ => "iterate",
                    };
                    writeln!(
                        out,
                        "{pad}for _, {names} in collections.{iterator}({source}) do"
                    )?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-existing", [mode @ ("0" | "1")]) => {
                    let condition = self.expression(indent)?;
                    writeln!(out, "{pad}while {condition} do")?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    out.push_str(&self.block(indent + 1)?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-classic", [mode @ ("0" | "1"), name]) => {
                    let name = identifier(name)?;
                    let initial = self.expression(indent + 1)?;
                    let condition = self.expression(indent + 2)?;
                    writeln!(out, "{pad}do\n{pad}    local {name}\n{pad}    {name} = {initial}\n{pad}    local carried = {name}")?;
                    writeln!(
                        out,
                        "{pad}    while true do\n{pad}        local {name} = carried"
                    )?;
                    writeln!(out, "{pad}        if not ({condition}) then break end")?;
                    out.push_str(&self.loop_body(indent + 2, *mode == "1")?);
                    writeln!(
                        out,
                        "{pad}        do\n{pad}            local {name} = {name}"
                    )?;
                    out.push_str(&self.block(indent + 3)?);
                    writeln!(out, "{pad}            carried = {name}\n{pad}        end\n{pad}    end\n{pad}end")?;
                }
                ("break", []) => match self.loop_wrappers.last() {
                    Some(true) => writeln!(out, "{pad}do loop_broken = true; break end")?,
                    Some(false) => writeln!(out, "{pad}do break end")?,
                    None => return Err("Break without a native loop".into()),
                },
                ("continue", []) if self.loop_wrappers.last() == Some(&true) => {
                    writeln!(out, "{pad}do break end")?;
                }
                ("if", ["0" | "1"]) => {
                    let condition = self.expression(indent)?;
                    writeln!(out, "{pad}if {condition} then")?;
                    out.push_str(&self.block(indent + 1)?);
                    if args[0] == "1" {
                        writeln!(out, "{pad}else")?;
                        out.push_str(&self.block(indent + 1)?);
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("switch", [count, fallback @ ("0" | "1")]) => {
                    let value = self.expression(indent + 1)?;
                    let count = count.parse::<usize>()?;
                    writeln!(out, "{pad}do\n{pad}    local switch_value = {value}")?;
                    if count == 0 {
                        if *fallback == "1" {
                            out.push_str(&self.block(indent + 1)?);
                        }
                    } else {
                        for index in 0..count {
                            let keyword = if index == 0 { "if" } else { "elseif" };
                            let ("case", modes) = self.record()? else {
                                return Err("Expected native switch case".into());
                            };
                            if modes.is_empty() {
                                return Err("A native switch case requires a label".into());
                            }
                            let mut conditions = Vec::new();
                            for mode in modes {
                                let case = self.expression(indent + 1)?;
                                let condition = match mode {
                                    "value" => format!("switch_value == {case}"),
                                    "identity" => format!("rawequal(switch_value, {case})"),
                                    _ => return Err("Invalid native switch comparison".into()),
                                };
                                conditions.push(condition);
                            }
                            let condition = conditions.join(" or ");
                            writeln!(out, "{pad}    {keyword} {condition} then")?;
                            out.push_str(&self.block(indent + 2)?);
                        }
                        if *fallback == "1" {
                            writeln!(out, "{pad}    else")?;
                            out.push_str(&self.block(indent + 2)?);
                        }
                        writeln!(out, "{pad}    end")?;
                    }
                    writeln!(out, "{pad}end")?;
                }
                ("scoped-block", []) => {
                    writeln!(out, "{pad}do")?;
                    out.push_str(&self.block(indent + 1)?);
                    writeln!(out, "{pad}end")?;
                }
                ("breakable-block", []) => {
                    writeln!(out, "{pad}repeat")?;
                    out.push_str(&self.loop_body(indent + 1, false)?);
                    writeln!(out, "{pad}until true")?;
                }
                ("while", [mode @ ("0" | "1")]) => {
                    let condition = self.expression(indent)?;
                    writeln!(out, "{pad}while {condition} do")?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("do-while", [mode @ ("0" | "1")]) => {
                    writeln!(out, "{pad}repeat")?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}until not ({})", self.expression(indent)?)?;
                }
                _ => return Err(format!("Unknown compiler statement '{tag}'").into()),
            }
        }
        Ok(out)
    }

    fn loop_body(&mut self, indent: usize, wrapped: bool) -> Compile<String> {
        self.loop_wrappers.push(wrapped);
        let body = self.block(indent + usize::from(wrapped));
        self.loop_wrappers.pop();
        if !wrapped {
            return body;
        }
        let pad = "    ".repeat(indent);
        Ok(format!("{pad}local loop_broken = false\n{pad}repeat\n{}{pad}until true\n{pad}if loop_broken then break end\n", body?))
    }

    fn binding_pattern(&mut self, indent: usize, out: &mut String) -> Compile<()> {
        let ("pattern-fields", fields) = self.record()? else {
            return Err("Expected nested binding fields".into());
        };
        let [count] = fields.as_slice() else {
            return Err("Invalid binding field count".into());
        };
        let pad = "    ".repeat(indent);
        for _ in 0..count.parse::<usize>()? {
            let (tag, fields) = self.record()?;
            let (key, name, default) = match (tag, fields.as_slice()) {
                ("object-field" | "tuple-field", [key, name, default @ ("0" | "1")]) => {
                    let key = if tag == "tuple-field" {
                        key.parse::<usize>()?.to_string()
                    } else {
                        quote(&decode(key)?)
                    };
                    (key, *name, *default == "1")
                }
                ("tuple-rest", [start, name]) => {
                    self.arrays = true;
                    writeln!(
                        out,
                        "{pad}{} = arraySlice(source, {})",
                        identifier(name)?,
                        start.parse::<usize>()?
                    )?;
                    continue;
                }
                _ => return Err("Invalid nested binding field".into()),
            };
            if name == "-" {
                writeln!(out, "{pad}do\n{pad}    local source = source[{key}]")?;
                if default {
                    writeln!(
                        out,
                        "{pad}    if source == nil then source = {} end",
                        self.expression(indent + 1)?
                    )?;
                }
                self.binding_pattern(indent + 1, out)?;
                writeln!(out, "{pad}end")?;
            } else {
                let name = identifier(name)?;
                writeln!(out, "{pad}{name} = source[{key}]")?;
                if default {
                    writeln!(
                        out,
                        "{pad}if {name} == nil then {name} = {} end",
                        self.expression(indent)?
                    )?;
                }
            }
        }
        Ok(())
    }

    fn module(&mut self, id: usize, dependencies: &mut Vec<usize>) -> Compile<String> {
        // The linker compares factory bytes across independently compiled chunks.
        self.temporary = 0;
        let start = self.position();
        let first_dependency = dependencies.len();
        let output = self.module_body(id, dependencies)?;
        let factory_locals = if self.fragments {
            2 + self.addon_globals.len()
        } else {
            0
        };
        if self.temporary == 0 || crate::lua_upvalues::fits_operand_budget(&output, factory_locals)
        {
            return Ok(output);
        }

        self.rewind(start);
        dependencies.truncate(first_dependency);
        self.lift_operands = false;
        let output = self.module_body(id, dependencies);
        self.lift_operands = true;
        output
    }

    fn module_body(&mut self, id: usize, dependencies: &mut Vec<usize>) -> Compile<String> {
        let mut locals = Vec::new();
        let mut exports = String::new();
        let mut declarations = String::new();
        let mut functions = String::new();
        let mut initialization = String::new();
        loop {
            let (tag, args) = self.record()?;
            match (tag, args.as_slice()) {
                ("end-module", []) => break,
                ("import", [name, dependency, key]) => {
                    let dependency = dependency.parse::<usize>()?;
                    if dependency == 0 || dependency >= id {
                        return Err(
                            "A runtime dependency must be linked before its importer".into()
                        );
                    }
                    let dependency = self.dependency_slot(dependencies, dependency);
                    writeln!(
                        declarations,
                        "local {} = modules[{dependency}][{}]",
                        identifier(name)?,
                        quote(&decode(key)?)
                    )?;
                }
                ("import-module", [name, dependency]) => {
                    let dependency = dependency.parse::<usize>()?;
                    if dependency == 0 || dependency >= id {
                        return Err("A namespace import must follow its dependency".into());
                    }
                    let dependency = self.dependency_slot(dependencies, dependency);
                    writeln!(
                        declarations,
                        "local {} = modules[{dependency}]",
                        identifier(name)?
                    )?;
                }
                ("re-export", [key, dependency, original]) => {
                    let dependency = dependency.parse::<usize>()?;
                    if dependency == 0 || dependency >= id {
                        return Err(
                            "A re-exported dependency must be linked before its importer".into(),
                        );
                    }
                    let dependency = self.dependency_slot(dependencies, dependency);
                    writeln!(
                        exports,
                        "module[{}] = modules[{dependency}][{}]",
                        quote(&decode(key)?),
                        quote(&decode(original)?)
                    )?;
                }
                ("export-binding", [key, name]) => {
                    writeln!(
                        exports,
                        "module[{}] = {}",
                        quote(&decode(key)?),
                        identifier(name)?
                    )?;
                }
                ("module-locals", names) if !names.is_empty() => {
                    for name in names {
                        let name = identifier(name)?;
                        if locals.len() >= 190 || locals.contains(&name) {
                            return Err("Invalid or excessive Lua module locals".into());
                        }
                        locals.push(name);
                    }
                }
                ("module-init", []) => initialization.push_str(&self.block(0)?),
                ("function" | "function-self", [export, name, params @ ..]) => {
                    let local = identifier(name)?;
                    if locals.len() >= 190 || locals.contains(&local) {
                        return Err("Invalid or excessive Lua module locals".into());
                    }
                    locals.push(local.clone());
                    let (params, prologue) = parameters(params, tag == "function-self", 1)?;
                    writeln!(functions, "{local} = function({params})")?;
                    functions.push_str(&prologue);
                    functions.push_str(&self.block(1)?);
                    functions.push_str("end\n");
                    if *export != "-" {
                        writeln!(exports, "module[{}] = {local}", quote(&decode(export)?))?;
                    }
                }
                ("binding" | "class", [export, name]) => {
                    let local = identifier(name)?;
                    if locals.len() >= 190 || locals.contains(&local) {
                        return Err("Invalid or excessive Lua module locals".into());
                    }
                    let value = if tag == "class" {
                        self.class_body()?
                    } else {
                        self.expression(0)?
                    };
                    writeln!(initialization, "{local} = {value}")?;
                    if *export != "-" {
                        writeln!(exports, "module[{}] = {local}", quote(&decode(export)?))?;
                    }
                    locals.push(local);
                }
                _ => return Err(format!("Unknown module instruction '{tag}'").into()),
            }
        }
        let mut out = String::from("local module = {}\n");
        out.push_str(&declarations);
        for local in locals {
            writeln!(out, "local {local}")?;
        }
        out.push_str(&functions);
        out.push_str(&initialization);
        out.push_str(&exports);
        out.push_str("return module\n");
        Ok(out)
    }

    fn dependency_slot(&self, dependencies: &mut Vec<usize>, dependency: usize) -> usize {
        if !self.fragments {
            return dependency;
        }
        if let Some(slot) = dependencies.iter().position(|&id| id == dependency) {
            return slot + 1;
        }
        dependencies.push(dependency);
        dependencies.len()
    }

    fn class_body(&mut self) -> Compile<String> {
        self.classes = true;
        let ("class-body", members) = self.record()? else {
            return Err("Expected native class body".into());
        };
        let [name, count, derived @ ("0" | "1")] = members.as_slice() else {
            return Err("Invalid class member count".into());
        };
        let derived = *derived == "1";
        let mut out = String::from(
            "(function()\n    local methods, getters, setters, statics = {}, {}, {}, {}\n",
        );
        if derived {
            let base = self.expression(1)?;
            writeln!(out, "    local base = {base}\n    local basePrototype = assert(classPrototypes[base], 'Expected a compiled Kumi base class')")?;
        }
        let mut accessors = false;
        for _ in 0..count.parse::<usize>()? {
            let (kind, member) = self.record()?;
            let table = match kind {
                "method" | "free-method" => "methods",
                "static-method" | "free-static-method" => "statics",
                "getter" => "getters",
                "setter" => "setters",
                _ => return Err("Invalid native class member".into()),
            };
            if table == "getters" || table == "setters" {
                accessors = true;
            }
            let [key, params @ ..] = member.as_slice() else {
                return Err("Missing class member name".into());
            };
            let (params, prologue) = parameters(params, !kind.starts_with("free-"), 2)?;
            writeln!(
                out,
                "    {table}[{}] = function({params})",
                quote(&decode(key)?)
            )?;
            out.push_str(&prologue);
            out.push_str(&self.block(2)?);
            out.push_str("    end\n");
        }
        let ("constructor", constructor) = self.record()? else {
            return Err("Expected native class constructor".into());
        };
        let [fields, params @ ..] = constructor.as_slice() else {
            return Err("Invalid native class constructor".into());
        };
        let (params, prologue) = parameters(params, true, 2)?;
        let base_prototype = if derived { ", basePrototype" } else { "" };
        writeln!(
            out,
            "    local prototype = classPrototype(methods, getters, setters{base_prototype})"
        )?;
        writeln!(out, "    local function construct({params})")?;
        out.push_str(&prologue);
        out.push_str(&self.block(2)?);
        let mut base_init = String::new();
        if derived {
            let (opcode, operands) = self.record()?;
            match (opcode, operands.as_slice()) {
                ("super-forward", []) => {
                    base_init.push_str("        basePrototype.kumiConstruct(self, ...)\n")
                }
                ("super-init", [count]) => {
                    let arguments = self.arguments(count.parse()?, 2)?.join(", ");
                    let separator = if arguments.is_empty() { "" } else { ", " };
                    writeln!(
                        base_init,
                        "        basePrototype.kumiConstruct(self{separator}{arguments})"
                    )?;
                }
                _ => return Err("Expected native base class initialization".into()),
            }
        }
        // Fields are collected first so a new instance's table is created with room for all of them.
        let mut keys: Vec<String> = Vec::new();
        let mut field_lines = String::new();
        for _ in 0..fields.parse::<usize>()? {
            let (operation @ ("class-field" | "define-class-field"), field) = self.record()? else {
                return Err("Expected native instance field".into());
            };
            let [key] = field.as_slice() else {
                return Err("Invalid native instance field".into());
            };
            let value = self.expression(2)?;
            let key = quote(&decode(key)?);
            // A declared field has no accessor of its name, so with accessors present it skips __newindex.
            if operation == "define-class-field" || (accessors && !derived) {
                writeln!(field_lines, "        rawset(self, {key}, {value})")?;
            } else {
                writeln!(field_lines, "        self[{key}] = {value}")?;
            }
            keys.push(key);
        }
        if derived || keys.is_empty() {
            out.push_str("        if self == nil then self = setmetatable({}, prototype) end\n");
        } else {
            let slots = keys.iter().map(|key| format!("[{key}] = nil")).collect::<Vec<_>>().join(", ");
            writeln!(out, "        if self == nil then self = setmetatable({{ {slots} }}, prototype) end")?;
        }
        out.push_str(&base_init);
        out.push_str(&field_lines);
        out.push_str(&self.block(2)?);
        out.push_str("        return self\n    end\n");
        let base_value = if derived { ", base" } else { "" };
        writeln!(
            out,
            "    return classValue(construct, prototype, methods, statics, {}{base_value})",
            quote(&decode(name)?)
        )?;
        out.push_str("end)()");
        Ok(out)
    }

    fn project(
        mut self,
        workspace: &Path,
        addon: bool,
        link: Option<&str>,
        plugin: Option<AddonPlugin>,
    ) -> Compile<Vec<u8>> {
        if self.records.next() != Some("kumi-project-1") {
            return Err("Unexpected Kumi project IR version".into());
        }
        let mut out = String::new();
        let mut modules = 0;
        let mut addon_assets = false;
        let mut addon_core = false;
        let mut identity = None;
        let mut fragments = Vec::new();
        loop {
            let (opcode, fields) = self.record()?;
            let mut dependencies = Vec::new();
            self.addon_globals.clear();
            let contents = match (opcode, fields.as_slice()) {
                ("entry", [id])
                    if identity.is_none() && modules > 0 && id.parse::<usize>()? == modules =>
                {
                    break
                }
                ("linked-module", [key, fingerprint])
                    if link.is_some()
                        && identity.is_none()
                        && fingerprint.len() == 64
                        && fingerprint.as_bytes().iter().all(u8::is_ascii_hexdigit) =>
                {
                    identity = Some((quote(&decode(key)?), quote(fingerprint)));
                    continue;
                }
                ("addon-core", [id]) if addon && !addon_core => {
                    let id = id.parse::<usize>()?;
                    if id == 0 || id > modules {
                        return Err("The addon UI core must already be linked".into());
                    }
                    let binding = if self.fragments {
                        "nativeContext.addonUi"
                    } else {
                        "addonUi"
                    };
                    writeln!(out, "{binding} = modules[{id}]")?;
                    addon_core = true;
                    continue;
                }
                ("module", [id]) if id.parse::<usize>()? == modules + 1 => {
                    self.module(modules + 1, &mut dependencies)?
                }
                ("native-signal", [id, source, fingerprint])
                    if id.parse::<usize>()? == modules + 1 =>
                {
                    let signal = crate::native_ir::signal_from_hashes(source, fingerprint)?;
                    crate::native_signal::emit(signal)
                }
                ("direct-tga", [id, input]) if addon && id.parse::<usize>()? == modules + 1 => {
                    let filename = decode(input)?;
                    let input = Path::new(&filename);
                    if !input.starts_with("Assets")
                        || !input
                            .components()
                            .all(|part| matches!(part, Component::Normal(_)))
                    {
                        return Err("Addon asset must be inside Assets".into());
                    }
                    let path = workspace.join(input);
                    let (width, height) = crate::assets::direct_tga_dimensions(&path)
                        .map_err(|error| format!("{filename}: {error}"))?;
                    addon_assets = true;
                    if self.fragments {
                        self.addon_globals.insert("addonTexturePath");
                    }
                    texture_module(&filename, [width, height, width, height])
                }
                ("addon-texture", [id, path, width, height, texture_width, texture_height])
                    if addon && id.parse::<usize>()? == modules + 1 =>
                {
                    let path = decode(path)?;
                    let hash = path
                        .strip_prefix("KumiGenerated/Assets/")
                        .and_then(|name| name.strip_suffix(".tga"));
                    if !hash.is_some_and(|hash| {
                        hash.len() == 64 && hash.as_bytes().iter().all(u8::is_ascii_hexdigit)
                    }) {
                        return Err("Invalid converted addon texture path".into());
                    }
                    let width: u32 = width.parse()?;
                    let height: u32 = height.parse()?;
                    let texture_width: u32 = texture_width.parse()?;
                    let texture_height: u32 = texture_height.parse()?;
                    if width == 0
                        || height == 0
                        || texture_width > crate::assets::MAX_TEXTURE_SIZE
                        || texture_height > crate::assets::MAX_TEXTURE_SIZE
                        || texture_width
                            != width
                                .checked_next_power_of_two()
                                .ok_or("Invalid texture width")?
                        || texture_height
                            != height
                                .checked_next_power_of_two()
                                .ok_or("Invalid texture height")?
                    {
                        return Err("Invalid converted addon texture dimensions".into());
                    }
                    addon_assets = true;
                    if self.fragments {
                        self.addon_globals.insert("addonTexturePath");
                    }
                    texture_module(&path, [width, height, texture_width, texture_height])
                }
                _ => return Err("Unexpected Kumi project module record".into()),
            };
            modules += 1;
            if link.is_some() {
                let (key, fingerprint) = identity.take().ok_or("Missing linked module identity")?;
                writeln!(
                    out,
                    "modules[{modules}] = cachedNativeModule({key}, {fingerprint})"
                )?;
                write!(out, "if modules[{modules}] == nil then\n    modules[{modules}] = initializeNativeModule({key}, {fingerprint}, ")?;
                if self.fragments {
                    if self.addon_globals.contains("addonUi") && !addon_core {
                        return Err(
                            "The addon UI core must be linked before a module captures UI".into(),
                        );
                    }
                    let mut factory = String::from("function(modules, nativeContext)\n");
                    for name in &self.addon_globals {
                        writeln!(factory, "local {name} = nativeContext.{name}")?;
                    }
                    factory.push_str(&contents);
                    factory.push_str("end");
                    let mut arguments = String::new();
                    if dependencies.is_empty() {
                        arguments.push_str(", nil");
                    } else {
                        arguments.push_str(", {");
                        for (index, dependency) in dependencies.into_iter().enumerate() {
                            if index != 0 {
                                arguments.push_str(", ");
                            }
                            write!(arguments, "modules[{dependency}]")?;
                        }
                        arguments.push('}');
                    }
                    arguments.push_str(", nativeContext)\nend\n");
                    fragments.push([
                        key,
                        fingerprint,
                        std::mem::take(&mut out),
                        factory,
                        arguments,
                    ]);
                } else {
                    out.push_str("function()\n");
                    out.push_str(&contents);
                    writeln!(out, "    end)\nend")?;
                }
            } else {
                writeln!(out, "modules[{modules}] = (function()")?;
                out.push_str(&contents);
                writeln!(out, "end)()")?;
            }
        }
        if self.records.next().is_some() {
            return Err("Trailing compiler input".into());
        }
        writeln!(out, "return modules[{modules}]")?;
        let mut bundle = String::from(LUA_HEADER);
        if addon {
            bundle.push_str("local addonName, addonTable = ...\n");
            if let Some(plugin) = plugin {
                bundle.push_str("local addonApp\n");
                if matches!(plugin, AddonPlugin::Embeddable) {
                    bundle.push_str("if type(addonTable) == 'table' and addonTable.ID == addonName and type(addonTable.RegisterPlugin) == 'function' then addonApp = addonTable end\n");
                }
                bundle.push_str("if addonApp == nil then\n    local dependency = C_AddOns.GetAddOnDependencies(addonName)\n    local core = dependency and _G[dependency]\n    addonApp = assert(type(core) == 'table' and core, 'Load the core addon before ' .. addonName)\nend\n");
            } else {
                bundle.push_str("local addonApp = addonTable\n");
            }
            if self.addon_args {
                bundle.push_str("local addonArgs = { ... }\n");
            }
            if self.addon_locale {
                bundle.push_str(
                    "local addonLocale = type(addonApp) == 'table' and addonApp.L or nil\n",
                );
            }
            if addon_core && !self.fragments {
                bundle.push_str("local addonUi\n");
            }
            if addon_assets {
                bundle.push_str("local function addonTexturePath(path)\n    return 'Interface\\\\AddOns\\\\' .. (addonApp.ID or addonName) .. '\\\\' .. path\nend\n");
            }
        }
        if let Some(stamp) = link {
            writeln!(bundle, "local nativeBuild = {}", quote(stamp))?;
            bundle.push_str(include_str!("addon-link.lua"));
        }
        self.write_helpers(&mut bundle, link.is_some(), false)?;
        bundle.push_str("local modules = {}\n");
        if self.fragments {
            bundle.push_str("local nativeDefinitions = nativeRegistry.definitions\nif nativeDefinitions == nil then error('Missing native Kumi package definitions for ' .. tostring(addonName), 0) end\nlocal nativeContext = { addonName = addonName, addonTable = addonTable, addonApp = addonApp");
            for (enabled, name) in [
                (self.addon_args, "addonArgs"),
                (self.addon_locale, "addonLocale"),
                (addon_assets, "addonTexturePath"),
            ] {
                if enabled {
                    write!(bundle, ", {name} = {name}")?;
                }
            }
            bundle.push_str(" }\n");
            let stamp = link.ok_or("A package fragment requires a linked addon")?;
            let mut prelude = String::from(LUA_HEADER);
            prelude.push_str("local addonName, addonApp = ...\n");
            writeln!(prelude, "local nativeBuild = {}", quote(stamp))?;
            prelude.push_str(include_str!("addon-link.lua"));
            prelude.push_str("if nativeRegistry.definitions ~= nil then error('Duplicate native Kumi package definitions', 0) end\n");
            self.write_helpers(&mut prelude, true, true)?;
            prelude.push_str("local definitions = {}\n");
            validate_fragment_lua(&bundle, &prelude, &out, &fragments)?;
            let mut packet = b"kumi-addon-fragments-1\n".to_vec();
            write_field(&mut packet, &bundle)?;
            write_field(&mut packet, &prelude)?;
            write_field(&mut packet, &out)?;
            for module in fragments {
                for field in module {
                    write_field(&mut packet, &field)?;
                }
            }
            return Ok(packet);
        }
        bundle.push_str(&out);
        crate::lua_upvalues::validate(&bundle)?;
        Ok(bundle.into_bytes())
    }

    fn write_helpers(&self, bundle: &mut String, linked: bool, all: bool) -> Compile<()> {
        if all || self.collections {
            if linked {
                bundle.push_str(
                    "local collections = nativeRegistry.collections\nif collections == nil then\n",
                );
            } else {
                bundle.push_str("local collections\n");
            }
            bundle.push_str(include_str!("collections.lua"));
            if linked {
                bundle.push_str("nativeRegistry.collections = collections\nend\n");
            }
        }
        if all || self.arrays {
            bundle.push_str(include_str!("arrays.lua"));
        }
        if all || self.classes || linked && self.types {
            let registry = if linked {
                "nativeRegistry.classPrototypes"
            } else {
                "setmetatable({}, { __mode = 'kv' })"
            };
            writeln!(bundle, "local classPrototypes = {registry}")?;
        }
        if all || self.classes {
            bundle.push_str(include_str!("classes.lua"));
        }
        if all || self.types {
            bundle.push_str("local function valueType(value)\n    local kind = type(value)\n    if kind == 'nil' then return 'undefined' end\n    if kind == 'table' then\n");
            if all || self.classes || linked {
                bundle.push_str("        if classPrototypes[value] then return 'function' end\n");
            }
            bundle.push_str("        return 'object'\n    end\n    return kind\nend\n");
        }
        if all || self.numbers {
            bundle.push_str(include_str!("numbers.lua"));
        }
        if all || self.wow_reads {
            bundle.push_str(include_str!("wow-reads.lua"));
        }
        if all || self.store_views {
            bundle.push_str(include_str!("setup-store.lua"));
        }
        if all || self.strings {
            bundle.push_str(include_str!("strings.lua"));
        }
        if all || self.tables {
            bundle.push_str(include_str!("records.lua"));
        }
        if all || self.errors {
            bundle.push_str(include_str!("errors.lua"));
        }
        Ok(())
    }
}

const LUA_HEADER: &str = "-- Generated by kumi-pack compile. Lua 5.1.\n";

fn validate_fragment_lua(
    header: &str,
    prelude: &str,
    footer: &str,
    fragments: &[[String; 5]],
) -> Compile<()> {
    // The linker can place a factory in either chunk. The helpers in scope
    // differ, so validate both arrangements before publishing the fragment.
    let mut private = header.to_owned();
    let mut shared = prelude.to_owned();
    for (index, [_, _, prefix, factory, suffix]) in fragments.iter().enumerate() {
        private.push_str(prefix);
        private.push_str(factory);
        private.push_str(suffix);
        writeln!(shared, "definitions[{}] = {factory}", index + 1)?;
    }
    private.push_str(footer);
    crate::lua_upvalues::validate(&private).map_err(|error| format!("Addon chunk: {error}"))?;
    crate::lua_upvalues::validate(&shared).map_err(|error| format!("KumiShared.lua: {error}"))?;
    Ok(())
}

fn write_field(packet: &mut Vec<u8>, field: &str) -> Compile<()> {
    packet.extend_from_slice(&u32::try_from(field.len())?.to_le_bytes());
    packet.extend_from_slice(field.as_bytes());
    Ok(())
}

fn texture_module(path: &str, [width, height, texture_width, texture_height]: [u32; 4]) -> String {
    let u_max = f64::from(width) / f64::from(texture_width);
    let v_max = f64::from(height) / f64::from(texture_height);
    format!(
        "return {{ default = {{ path = addonTexturePath({}), width = {width}, height = {height}, uMax = {u_max}, vMax = {v_max} }} }}\n",
        quote(&path.replace('/', "\\")),
    )
}

fn update_number(preparation: &str, target: &str, operator: &str, result: &str) -> String {
    format!("(function() {preparation}local old = {target}; local new = old {operator} 1; {target} = new; return {result} end)()")
}

pub enum AddonPlugin {
    External,
    Embeddable,
}

pub struct ProjectCompile<'a> {
    pub workspace: &'a Path,
    pub sdk: &'a Path,
    pub config: Option<&'a Path>,
    pub source: &'a Path,
    pub output: &'a Path,
    pub check: bool,
    pub addon: bool,
    /// Compile an SDK test fixture: addon semantics plus its declared mock globals.
    pub test: bool,
    pub link: Option<&'a str>,
    pub assets: Option<&'a Path>,
    pub plugin: Option<AddonPlugin>,
    pub fragments: bool,
}

pub fn compile(project: &Path, request: ProjectCompile<'_>) -> Compile<()> {
    let ProjectCompile {
        workspace,
        sdk,
        config,
        source,
        output,
        check,
        addon,
        test,
        link,
        assets,
        plugin,
        fragments,
    } = request;
    let mut command = Command::new("node");
    command
        .current_dir(project)
        .args(["--v8-pool-size=1", "--input-type=module", "-"])
        .arg(source)
        .arg(workspace)
        .arg(sdk)
        .arg(config.unwrap_or_else(|| Path::new("")))
        .arg(match (addon, test) {
            (_, true) => "test",
            (true, false) => "addon",
            (false, false) => "standalone",
        })
        .arg(link.unwrap_or(""))
        .arg(assets.unwrap_or_else(|| Path::new("")))
        .arg(if assets.is_some() {
            std::env::current_exe()?
        } else {
            PathBuf::new()
        })
        .arg(if check { "check" } else { "" })
        .arg(if fragments { "fragments" } else { "" })
        .env("UV_THREADPOOL_SIZE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn()?;
    let sent = child
        .stdin
        .take()
        .ok_or("Missing TypeScript frontend stdin")?
        .write_all(include_bytes!("project-front.mjs"));
    let result = child.wait_with_output()?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .trim()
            .to_owned()
            .into());
    }
    sent?;
    let frontend = String::from_utf8(result.stdout)?;
    let lua = Emitter {
        records: frontend.lines(),
        collections: false,
        arrays: false,
        classes: false,
        types: false,
        numbers: false,
        wow_reads: false,
        store_views: false,
        strings: false,
        tables: false,
        errors: false,
        addon_args: false,
        addon_locale: false,
        fragments,
        addon_globals: BTreeSet::new(),
        loop_wrappers: Vec::new(),
        temporary: 0,
        lift_operands: true,
    }
    .project(workspace, addon, link, plugin)?;
    if fs::read(output).ok().as_deref() != Some(&lua) {
        if check {
            return Err(format!("{} is stale; run kumi-pack compile", output.display()).into());
        }
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)?;
        }
        let temporary = output.with_extension(format!("lua.{}.tmp", std::process::id()));
        let published = fs::write(&temporary, lua).and_then(|()| fs::rename(&temporary, output));
        if published.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        published?;
    }
    println!("{} -> {}", source.display(), output.display());
    Ok(())
}

pub fn emit_native(input: &Path, output: &Path) -> Compile<()> {
    let ir = crate::native_ir::read_signal(input)?;
    let lua = crate::native_signal::emit(ir);
    crate::lua_upvalues::validate(&lua)?;
    fs::write(output, lua)?;
    Ok(())
}

fn validate_method(method: &str) -> Compile<()> {
    identifier(method)?;
    // WoW's typed native methods have identifier names. Reject Lua keywords.
    if matches!(
        method,
        "and"
            | "break"
            | "do"
            | "else"
            | "elseif"
            | "end"
            | "false"
            | "for"
            | "function"
            | "if"
            | "in"
            | "local"
            | "nil"
            | "not"
            | "or"
            | "repeat"
            | "return"
            | "then"
            | "true"
            | "until"
            | "while"
    ) {
        return Err("Invalid native method name in compiler input".into());
    }
    Ok(())
}

/// A bare Lua name can be read more than once without invoking a getter or another metamethod.
fn simple_name(expression: &str) -> bool {
    let mut bytes = expression.bytes();
    bytes.next().is_some_and(|byte| byte.is_ascii_alphabetic() || byte == b'_')
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        && !matches!(expression, "nil" | "true" | "false")
}

/// A number or plain string literal.
fn simple_literal(expression: &str) -> bool {
    let bytes = expression.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    if bytes[0] == b'"' {
        return bytes.len() >= 2 && bytes[bytes.len() - 1] == b'"' && !expression[1..bytes.len() - 1].contains(['"', '\\']);
    }
    expression.parse::<f64>().is_ok()
}
