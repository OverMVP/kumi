use super::*;

impl<'a> Emitter<'a> {
    pub(super) fn block(&mut self, indent: usize) -> Compile<String> {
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
                    self.local_value(&mut out, indent, &identifier(name)?)?;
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
                    self.local_value(&mut out, indent + 1, "tuple")?;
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
                        if simple_name(&receiver) && plain_value(&value) {
                            // Neither side can run code, so the target needs no snapshot before the value.
                            writeln!(out, "{pad}{receiver}[{key}] = {value}")?;
                        } else {
                            writeln!(
                                out,
                                "{pad}do local target = {receiver}; target[{key}] = {value} end"
                            )?;
                        }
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
                    match offset.parse::<u32>() {
                        // A literal slot of a named tuple written from a name or literal: a direct store.
                        Ok(slot) if simple_name(&target) && plain_value(&value) => {
                            writeln!(out, "{pad}{target}[{}] = {value}", u64::from(slot) + 1)?;
                        }
                        _ => writeln!(out, "{pad}do local target = {target}; local index = ({offset}) + 1; target[index] = {value} end")?,
                    }
                }
                ("effect", []) => {
                    let (operation, operands) = self.record()?;
                    if matches!(operation, "optional-call" | "optional-member-call") {
                        let (setup, call) =
                            self.optional_call(operation, &operands, indent + 1, "break")?;
                        writeln!(out, "{pad}repeat {setup}{call} until true")?;
                    } else if let ("optional-chain", [steps], true) =
                        (operation, operands.as_slice(), self.lift_operands)
                    {
                        let body = self.optional_chain_effect(steps.parse()?, indent + 1)?;
                        writeln!(out, "{pad}repeat {body}until true")?;
                    } else if operation == "optional-chain" {
                        // A closure-free chain is an `and` expression, which Lua does not accept as a statement.
                        let value = self.call(operation, &operands, indent + 1)?;
                        writeln!(out, "{pad}do local _ = {value} end")?;
                    } else if self.lift_operands
                        && operation == "array-push-present"
                        && operands.is_empty()
                    {
                        let plan = self.plan_dense_push(indent + 1, false)?;
                        writeln!(out, "{pad}do\n{}{pad}end", plan.setup)?;
                    } else if self.lift_operands
                        && (matches!(operation, "call" | "method" | "method-index")
                            || operation == "array-push" && operands.is_empty())
                    {
                        let plan = if operation == "array-push" {
                            self.plan_checked_push(indent + 1)?
                        } else {
                            self.plan_call(operation, &operands, indent + 1)?
                        };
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
                    self.begin_while(&mut out, indent)?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    out.push_str(&self.block(indent + 1)?);
                    writeln!(out, "{pad}end")?;
                }
                ("for-classic", [mode @ ("0" | "1"), name]) => {
                    let name = identifier(name)?;
                    let initial = self.expression(indent + 1)?;
                    let condition = self.plan_scalar(indent + 2)?;
                    writeln!(out, "{pad}do\n{pad}    local {name}\n{pad}    {name} = {initial}\n{pad}    local carried = {name}")?;
                    writeln!(
                        out,
                        "{pad}    while true do\n{pad}        local {name} = carried"
                    )?;
                    self.break_unless(&mut out, &condition, indent + 2, indent + 2)?;
                    out.push_str(&self.loop_body(indent + 2, *mode == "1")?);
                    writeln!(
                        out,
                        "{pad}        do\n{pad}            local {name} = {name}"
                    )?;
                    out.push_str(&self.block(indent + 3)?);
                    writeln!(out, "{pad}            carried = {name}\n{pad}        end\n{pad}    end\n{pad}end")?;
                }
                ("break", []) => match self.loop_wrappers.last_mut() {
                    Some(current) if current.wrapped => {
                        current.has_break = true;
                        writeln!(out, "{pad}do loop_broken = true; break end")?;
                    }
                    Some(_) => writeln!(out, "{pad}do break end")?,
                    None => return Err("Break without a native loop".into()),
                },
                ("continue", [])
                    if self.loop_wrappers.last().is_some_and(|entry| entry.wrapped) =>
                {
                    writeln!(out, "{pad}do break end")?;
                }
                ("if", ["0" | "1"]) => {
                    let scoped = self.begin_if(&mut out, indent)?;
                    let inner = "    ".repeat(indent + scoped);
                    out.push_str(&self.block(indent + scoped + 1)?);
                    if args[0] == "1" {
                        writeln!(out, "{inner}else")?;
                        out.push_str(&self.block(indent + scoped + 1)?);
                    }
                    writeln!(out, "{inner}end")?;
                    if scoped != 0 {
                        writeln!(out, "{pad}end")?;
                    }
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
                    self.begin_while(&mut out, indent)?;
                    out.push_str(&self.loop_body(indent + 1, *mode == "1")?);
                    writeln!(out, "{pad}end")?;
                }
                ("do-while", [mode @ ("0" | "1")]) => {
                    let body = self.loop_body(indent + 1, *mode == "1")?;
                    let condition = self.plan_scalar(indent)?;
                    if condition.setup.is_empty() {
                        writeln!(
                            out,
                            "{pad}repeat\n{body}{pad}until not ({})",
                            condition.value
                        )?;
                    } else {
                        writeln!(out, "{pad}while true do\n{body}")?;
                        self.break_unless(&mut out, &condition, indent + 1, indent)?;
                        writeln!(out, "{pad}end")?;
                    }
                }
                _ => return Err(format!("Unknown compiler statement '{tag}'").into()),
            }
        }
        Ok(out)
    }

    fn loop_body(&mut self, indent: usize, wrapped: bool) -> Compile<String> {
        self.loop_wrappers.push(LoopWrapper {
            wrapped,
            has_break: false,
        });
        let body = self.block(indent + usize::from(wrapped));
        let current = self.loop_wrappers.pop().expect("active loop");
        if !wrapped {
            return body;
        }
        let pad = "    ".repeat(indent);
        if !current.has_break {
            return Ok(format!("{pad}repeat\n{}{pad}until true\n", body?));
        }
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
}
