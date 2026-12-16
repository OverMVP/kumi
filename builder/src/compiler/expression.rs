use super::*;

impl<'a> Emitter<'a> {
    pub(super) fn expression(&mut self, indent: usize) -> Compile<String> {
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
                [name @ ("wowReadable"
                | "wowReadableSecond"
                | "wowReadableThird"
                | "wowOptionalReadable")],
            ) => {
                self.wow_reads = true;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("numberFinite" | "numberNaN" | "numberInteger" | "numberMin" | "numberMax"
                | "numberMin2" | "numberMax2" | "numberValue" | "numberRound"
                | "numberFixed")],
            ) => {
                self.numbers = true;
                Ok((*name).into())
            }
            (
                "global",
                [name @ ("isLuaArray" | "arrayIncludes" | "arrayIndexOf" | "arrayJoin"
                | "arraySearch" | "arraySlice" | "arrayTakeTail" | "arraySplice"
                | "arraySpliceInsert" | "arraySort" | "arrayEvery" | "arraySome"
                | "arrayForEach" | "arrayMap" | "arrayFilter" | "arrayFind"
                | "arrayFindIndex" | "arrayFlatMap" | "arrayPushAll" | "arrayPushValues"
                | "arrayPushSlots" | "arrayFromLength" | "arrayConcat" | "arrayUnshift"
                | "arrayReduce" | "arrayPop" | "arrayShift" | "arrayReverse")],
            ) => {
                self.arrays = true;
                Ok(match *name {
                    "arrayPop" => "arrays.pop",
                    "arraySearch" => "arrays.search",
                    _ => name,
                }
                .into())
            }
            (
                "global",
                [name @ ("copyFields"
                | "setField"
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
                [op @ ("==" | "~="), kind @ ("boolean" | "number" | "string" | "nil" | "table")],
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
                | "array-push-present"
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
            ("array", [count]) => Ok(self.array(count.parse()?, indent, false)?.value),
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
                // The selected operand can itself be false or nil. Only the test is coerced.
                match (then_value.as_str(), else_value.as_str()) {
                    ("true", _) => {
                        return Ok(format!("((not not ({condition})) or ({else_value}))"))
                    }
                    ("false", _) => return Ok(format!("((not ({condition})) and ({else_value}))")),
                    (_, "true") => return Ok(format!("((not ({condition})) or ({then_value}))")),
                    (_, "false") => {
                        return Ok(format!("((not not ({condition})) and ({then_value}))"))
                    }
                    _ => {}
                }
                // Local reads and constants cannot invoke a getter or run a discarded arm.
                let inert = |v: &str| {
                    v == "nil" || simple_literal(v) || (v.starts_with("v_") && simple_name(v))
                };
                if inert(&then_value) && inert(&else_value) {
                    self.tables = true;
                    return Ok(format!(
                        "selectValue({condition}, {then_value}, {else_value})"
                    ));
                }
                Ok(format!("(function() if {condition} then return {then_value} else return {else_value} end end)()"))
            }
            ("nullish", []) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                if simple_name(&right)
                    || simple_literal(&right)
                    || matches!(right.as_str(), "true" | "false" | "nil")
                {
                    self.tables = true;
                    return Ok(format!("nullishOr({left}, {right})"));
                }
                Ok(format!("(function() local value = {left}; if value == nil then return {right} end; return value end)()"))
            }
            _ if is_scalar_operator(tag) => {
                Ok(self.plan_operator(tag, &args, indent, false)?.value)
            }
            _ if is_scalar_access(tag) => Ok(self.plan_access(tag, &args, indent, false)?.value),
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

    pub(super) fn array(&mut self, count: usize, indent: usize, lift: bool) -> Compile<ScalarPlan> {
        let mut parts = Vec::with_capacity(count);
        let mut mixed = false;
        for index in 0..count {
            if self.records.clone().next() == Some("spread-array") {
                self.records.next();
                parts.push(ArrayPart::Spread(self.operand(indent, lift)?));
                mixed |= index + 1 != count;
            } else {
                parts.push(ArrayPart::Value(self.operand(indent, lift)?));
            }
        }
        if !mixed {
            let mut entries = Vec::with_capacity(count);
            for part in parts {
                let entry = match part {
                    ArrayPart::Value(entry) => entry,
                    ArrayPart::Spread(mut entry) => {
                        let helper = if entry.setup.is_empty() {
                            "unpack".to_string()
                        } else {
                            let mut setup = String::new();
                            let helper = self.save_operand(&mut setup, "unpack", indent)?;
                            setup.push_str(&entry.setup);
                            entry.setup = setup;
                            helper
                        };
                        entry.value = format!("{helper}({})", entry.value);
                        entry
                    }
                };
                entries.push(entry);
            }
            let mut setup = String::new();
            let entries = self.ordered_operands(&mut setup, entries, indent)?;
            return Ok(ScalarPlan {
                setup,
                value: format!("{{ {} }}", entries.join(", ")),
            });
        }
        self.arrays = true;
        if lift {
            let pad = "    ".repeat(indent);
            let mut setup = String::new();
            let value = self.save_operand(&mut setup, "{}", indent)?;
            for part in parts {
                let (entry, spread) = match part {
                    ArrayPart::Value(entry) => (entry, false),
                    ArrayPart::Spread(entry) => (entry, true),
                };
                let scoped = !entry.setup.is_empty();
                if scoped {
                    writeln!(setup, "{pad}do")?;
                    entry.write_nested_setup(&mut setup)?;
                }
                let inset = if scoped { "    " } else { "" };
                if spread {
                    writeln!(setup, "{pad}{inset}arrayAppend({value}, {})", entry.value)?;
                } else {
                    writeln!(setup, "{pad}{inset}{value}[#{value} + 1] = {}", entry.value)?;
                }
                if scoped {
                    writeln!(setup, "{pad}end")?;
                }
            }
            return Ok(ScalarPlan { setup, value });
        }
        let mut out = String::from("(function() local values = {}; ");
        for part in parts {
            match part {
                ArrayPart::Value(value) => write!(out, "values[#values + 1] = {}; ", value.value)?,
                ArrayPart::Spread(source) => {
                    write!(out, "arrayAppend(values, {}); ", source.value)?
                }
            }
        }
        out.push_str("return values end)()");
        Ok(ScalarPlan::inline(out))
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

    pub(super) fn render_object(
        &mut self,
        parts: Vec<ObjectPart>,
        spread: bool,
    ) -> Compile<String> {
        if !spread {
            let fields = parts
                .into_iter()
                .map(|part| match part {
                    ObjectPart::Field(mut key, value) => {
                        self.snapshot_before_inline_setup(&mut key, &value);
                        format!("[{key}] = {value}")
                    }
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
            if let Some(ObjectPart::Field(mut key, value)) = parts.next() {
                self.snapshot_before_inline_setup(&mut key, &value);
                leading.push(format!("[{key}] = {value}"));
            }
        }
        let mut out = if leading.is_empty() {
            "{}".to_string()
        } else {
            format!("{{ {} }}", leading.join(", "))
        };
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
}
