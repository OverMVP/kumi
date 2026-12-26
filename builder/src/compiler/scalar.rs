use super::*;

impl<'a> Emitter<'a> {
    pub(super) fn temporary(&mut self) -> String {
        self.temporary += 1;
        format!(
            "{}{number}",
            crate::lua_upvalues::LIFTED_OPERAND_PREFIX,
            number = self.temporary
        )
    }

    pub(super) fn save_operand(
        &mut self,
        setup: &mut String,
        value: &str,
        indent: usize,
    ) -> Compile<String> {
        let name = self.temporary();
        let pad = "    ".repeat(indent);
        writeln!(setup, "{pad}local {name} = {value}")?;
        Ok(name)
    }

    pub(super) fn plan_checked_push(&mut self, indent: usize) -> Compile<ScalarPlan> {
        self.arrays = true;
        let array = self.plan_scalar(indent)?;
        let item = self.plan_scalar(indent)?;
        let mut setup = String::new();
        let values = self.ordered_operands(&mut setup, vec![array, item], indent)?;
        Ok(ScalarPlan {
            setup,
            value: format!("arrays.push({}, {})", values[0], values[1]),
        })
    }

    pub(super) fn plan_dense_push(
        &mut self,
        indent: usize,
        keep_length: bool,
    ) -> Compile<ScalarPlan> {
        let array = self.plan_scalar(indent)?;
        let item = self.plan_scalar(indent)?;
        let mut setup = array.setup;
        let array = self.save_operand(&mut setup, &array.value, indent)?;
        setup.push_str(&item.setup);

        // The pushed value may change the array or its length while it is evaluated.
        let item = if simple_literal(&item.value) || matches!(item.value.as_str(), "true" | "false")
        {
            item.value
        } else {
            self.save_operand(&mut setup, &item.value, indent)?
        };
        let length = format!("#{array} + 1");
        let index = if keep_length {
            self.save_operand(&mut setup, &length, indent)?
        } else {
            length
        };
        let pad = "    ".repeat(indent);
        writeln!(setup, "{pad}{array}[{index}] = {item}")?;
        Ok(ScalarPlan {
            setup,
            value: index,
        })
    }

    pub(super) fn snapshot_before_inline_setup(&self, first: &mut String, next: &str) {
        if self.snapshot_inline_operands
            && first.starts_with("v_")
            && simple_name(first)
            && next.contains("(function(")
        {
            // Lua may leave a local in its original register until the binary or indexing
            // instruction. An inline IIFE can change that local before the instruction reads it.
            *first = format!("{}{first})))", crate::lua_upvalues::INLINE_OPERAND_PREFIX);
        }
    }

    /// Evaluate each argument once, before any statements needed by later arguments. A tail spread keeps its arity.
    pub(super) fn ordered_operands(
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

    pub(super) fn plan_arguments(
        &mut self,
        count: usize,
        indent: usize,
    ) -> Compile<Vec<ScalarPlan>> {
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

    pub(super) fn operand(&mut self, indent: usize, lift: bool) -> Compile<ScalarPlan> {
        if lift {
            self.plan_scalar(indent)
        } else {
            Ok(ScalarPlan::inline(self.expression(indent)?))
        }
    }

    fn lazy_operands(
        &mut self,
        mut left: ScalarPlan,
        right: ScalarPlan,
        operator: &str,
        indent: usize,
    ) -> Compile<ScalarPlan> {
        if right.setup.is_empty() {
            left.value = format!("({} {operator} {})", left.value, right.value);
            return Ok(left);
        }
        let value = self.save_operand(&mut left.setup, &left.value, indent)?;
        let guard = if operator == "and" { "" } else { "not " };
        let pad = "    ".repeat(indent);
        writeln!(left.setup, "{pad}if {guard}{value} then")?;
        right.write_nested_setup(&mut left.setup)?;
        writeln!(left.setup, "{pad}    {value} = {}\n{pad}end", right.value)?;
        Ok(ScalarPlan {
            setup: left.setup,
            value,
        })
    }

    pub(super) fn plan_operator(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
        lift: bool,
    ) -> Compile<ScalarPlan> {
        match (tag, fields) {
            ("not" | "negate", []) => {
                let mut operand = self.operand(indent, lift)?;
                operand.value = if tag == "not" {
                    format!("(not {})", operand.value)
                } else {
                    format!("(-({}))", operand.value)
                };
                Ok(operand)
            }
            ("select-truthy" | "select-else-truthy", []) => {
                let mut condition = self.operand(indent, lift)?;
                let then_value = self.operand(indent, lift)?;
                let else_value = self.operand(indent, lift)?;
                // Retain the frontend's and/or form, including its runtime truth tests.
                let (first, last) = if tag == "select-truthy" {
                    condition.value = format!("({})", condition.value);
                    (then_value, else_value)
                } else {
                    condition.value = format!("(not ({}))", condition.value);
                    (else_value, then_value)
                };
                if first.setup.is_empty() && last.setup.is_empty() {
                    condition.value = format!(
                        "({} and ({}) or ({}))",
                        condition.value, first.value, last.value
                    );
                    return Ok(condition);
                }
                let guarded = self.lazy_operands(condition, first, "and", indent)?;
                self.lazy_operands(guarded, last, "or", indent)
            }
            ("binary", ["and" | "or"]) | ("nullish-or", []) => {
                let mut left = self.operand(indent, lift)?;
                let mut right = self.operand(indent, lift)?;
                let operator = if tag == "nullish-or" {
                    left.value = format!("({})", left.value);
                    right.value = format!("({})", right.value);
                    "or"
                } else {
                    fields[0]
                };
                self.lazy_operands(left, right, operator, indent)
            }
            (
                "binary",
                [operator @ ("==" | "~=" | "+" | "-" | "*" | "^" | "/" | "<" | "<=" | ">" | ">="
                | ".." | "%")],
            ) => self.eager_binary(operator, *operator == "%", indent, lift),
            ("lua-modulo", []) => self.eager_binary("%", false, indent, lift),
            _ => Err("Invalid scalar operator".into()),
        }
    }

    fn eager_binary(
        &mut self,
        operator: &str,
        remainder: bool,
        indent: usize,
        lift: bool,
    ) -> Compile<ScalarPlan> {
        let mut left = self.operand(indent, lift)?;
        let right = self.operand(indent, lift)?;
        let mut setup = String::new();
        if !remainder && right.setup.is_empty() {
            self.snapshot_before_inline_setup(&mut left.value, &right.value);
        }
        let value = if remainder {
            let helper = if left.setup.is_empty() && right.setup.is_empty() {
                "math.fmod".to_string()
            } else {
                self.save_operand(&mut setup, "math.fmod", indent)?
            };
            let operands = self.ordered_operands(&mut setup, vec![left, right], indent)?;
            format!("{helper}({})", operands.join(", "))
        } else {
            let operands = self.ordered_operands(&mut setup, vec![left, right], indent)?;
            format!("({} {operator} {})", operands[0], operands[1])
        };
        Ok(ScalarPlan { setup, value })
    }

    pub(super) fn plan_access(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
        lift: bool,
    ) -> Compile<ScalarPlan> {
        let mut target = self.operand(indent, lift)?;
        match (tag, fields) {
            ("property" | "has-property" | "optional-property", [key]) => {
                let key = quote(&decode(key)?);
                let receiver = &target.value;
                target.value = match tag {
                    "has-property" => format!("(({receiver})[{key}] ~= nil)"),
                    "optional-property" if target.setup.is_empty() && simple_name(receiver) => {
                        format!("({receiver} and {receiver}[{key}])")
                    }
                    "optional-property" => {
                        self.tables = true;
                        format!("fieldOf({receiver}, {key})")
                    }
                    _ => format!("({receiver})[{key}]"),
                };
                Ok(target)
            }
            ("array-length" | "string-length", []) => {
                target.value = format!("(#({}))", target.value);
                Ok(target)
            }
            ("array-index" | "table-index", []) => {
                let mut key = self.operand(indent, lift)?;
                if key.setup.is_empty() {
                    self.snapshot_before_inline_setup(&mut target.value, &key.value);
                }
                if tag == "array-index" {
                    key.value = format!("({}) + 1", key.value);
                }
                let mut setup = String::new();
                let operands = self.ordered_operands(&mut setup, vec![target, key], indent)?;
                Ok(ScalarPlan {
                    setup,
                    value: format!("({})[{}]", operands[0], operands[1]),
                })
            }
            ("optional-index" | "optional-array-index" | "optional-length", []) => {
                self.plan_guarded_access(tag, target, indent, lift)
            }
            _ => Err("Invalid scalar access".into()),
        }
    }

    fn plan_guarded_access(
        &mut self,
        tag: &str,
        target: ScalarPlan,
        indent: usize,
        lift: bool,
    ) -> Compile<ScalarPlan> {
        let mut key = if tag == "optional-length" {
            ScalarPlan::inline(String::new())
        } else {
            self.operand(indent, lift)?
        };
        let stable_key = simple_name(&key.value) || simple_literal(&key.value);
        if tag == "optional-array-index" {
            key.value = format!("({}) + 1", key.value);
        }
        let receiver = &target.value;
        if stable_key && target.setup.is_empty() && key.setup.is_empty() && simple_name(receiver) {
            return Ok(ScalarPlan::inline(format!(
                "({receiver} and {receiver}[{}])",
                key.value
            )));
        }
        if !lift {
            let value = if tag == "optional-length" {
                format!(
                    "(function() local target = {receiver}; if target ~= nil then return #target end; return nil end)()"
                )
            } else {
                format!(
                    "(function(indexedTarget) if indexedTarget ~= nil then return indexedTarget[{}] end; return nil end)({receiver})",
                    key.value
                )
            };
            return Ok(ScalarPlan::inline(value));
        }
        let pad = "    ".repeat(indent);
        let mut setup = target.setup;
        let value = self.save_operand(&mut setup, receiver, indent)?;
        writeln!(setup, "{pad}if {value} ~= nil then")?;
        key.write_nested_setup(&mut setup)?;
        let read = if tag == "optional-length" {
            format!("#{value}")
        } else {
            format!("{value}[{}]", key.value)
        };
        writeln!(setup, "{pad}    {value} = {read}\n{pad}end")?;
        Ok(ScalarPlan { setup, value })
    }

    pub(super) fn plan_call(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
    ) -> Compile<ScalarPlan> {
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
                    let key = if value.setup.is_empty() {
                        let mut key = key.value;
                        self.snapshot_before_inline_setup(&mut key, &value.value);
                        key
                    } else if simple_literal(&key.value) {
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
    pub(super) fn plan_scalar(&mut self, indent: usize) -> Compile<ScalarPlan> {
        if !self.lift_operands {
            return Ok(ScalarPlan::inline(self.expression(indent)?));
        }
        if let Some(operation) = self.array_operation() {
            return self.array_loop(operation, indent);
        }
        match self.next_opcode() {
            Some(tag) if is_scalar_operator(tag) => {
                let (tag, fields) = self.record()?;
                self.plan_operator(tag, &fields, indent, true)
            }
            Some(tag) if is_scalar_access(tag) => {
                let (tag, fields) = self.record()?;
                self.plan_access(tag, &fields, indent, true)
            }
            Some("call" | "method" | "method-index") => {
                let (tag, args) = self.record()?;
                let mut plan = self.plan_call(tag, &args, indent)?;
                plan.value = format!("({})", plan.value);
                Ok(plan)
            }
            Some("array-push" | "array-push-present") => {
                let (tag, fields) = self.record()?;
                if !fields.is_empty() {
                    return Err("Invalid array push".into());
                }
                if tag == "array-push" {
                    self.plan_checked_push(indent)
                } else {
                    self.plan_dense_push(indent, true)
                }
            }
            Some("assignment" | "nullish-assignment" | "logical-assignment" | "compound") => {
                let (tag, fields) = self.record()?;
                self.plan_assignment(tag, &fields, indent)
            }
            Some("update-local" | "update-property" | "update-index") => {
                let (tag, fields) = self.record()?;
                self.plan_update(tag, &fields, indent)
            }
            Some("object") => {
                let (_, args) = self.record()?;
                let [count] = args.as_slice() else {
                    return Err("Invalid object field count".into());
                };
                self.plan_object(count.parse()?, indent)
            }
            Some("array") => {
                let (_, args) = self.record()?;
                let [count] = args.as_slice() else {
                    return Err("Invalid array entry count".into());
                };
                self.array(count.parse()?, indent, true)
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

    pub(super) fn has_scalar_branch(&self) -> bool {
        matches!(
            self.next_opcode(),
            Some(
                "nullish" | "select" | "optional-call" | "optional-member-call" | "optional-chain"
            )
        )
    }

    pub(super) fn can_plan_scalar(&self) -> bool {
        self.lift_operands
            && self.next_opcode().is_some_and(|tag| {
                matches!(
                    tag,
                    "call"
                        | "method"
                        | "method-index"
                        | "array-push"
                        | "array-push-present"
                        | "object"
                        | "array"
                        | "assignment"
                        | "nullish-assignment"
                        | "logical-assignment"
                        | "compound"
                        | "update-local"
                        | "update-property"
                        | "update-index"
                ) || is_scalar_operator(tag)
                    || is_scalar_access(tag)
            })
    }

    pub(super) fn next_opcode(&self) -> Option<&str> {
        self.records.clone().next()?.split('\t').next()
    }

    pub(super) fn begin_if(&mut self, out: &mut String, indent: usize) -> Compile<usize> {
        let condition = self.plan_scalar(indent)?;
        let scoped = usize::from(!condition.setup.is_empty());
        let pad = "    ".repeat(indent);
        if scoped != 0 {
            writeln!(out, "{pad}do")?;
            condition.write_nested_setup(out)?;
        }
        let inner = "    ".repeat(indent + scoped);
        writeln!(out, "{inner}if {} then", condition.value)?;
        Ok(scoped)
    }

    pub(super) fn local_value(
        &mut self,
        out: &mut String,
        indent: usize,
        name: &str,
    ) -> Compile<()> {
        let plan = self.plan_scalar(indent)?;
        let pad = "    ".repeat(indent);
        if plan.setup.is_empty() {
            writeln!(out, "{pad}local {name} = {}", plan.value)?;
        } else {
            writeln!(out, "{pad}local {name}")?;
            plan.write_result(out, indent, Some(name))?;
        }
        Ok(())
    }

    pub(super) fn break_unless(
        &self,
        out: &mut String,
        condition: &ScalarPlan,
        indent: usize,
        condition_indent: usize,
    ) -> Compile<()> {
        let pad = "    ".repeat(indent);
        if condition.setup.is_empty() {
            writeln!(out, "{pad}if not ({}) then break end", condition.value)?;
        } else {
            writeln!(out, "{pad}do")?;
            condition.write_shifted_setup(out, indent + 1 - condition_indent)?;
            writeln!(
                out,
                "{pad}    if not ({}) then break end\n{pad}end",
                condition.value
            )?;
        }
        Ok(())
    }

    pub(super) fn begin_while(&mut self, out: &mut String, indent: usize) -> Compile<()> {
        let condition = self.plan_scalar(indent)?;
        let pad = "    ".repeat(indent);
        if condition.setup.is_empty() {
            writeln!(out, "{pad}while {} do", condition.value)?;
        } else {
            writeln!(out, "{pad}while true do")?;
            self.break_unless(out, &condition, indent + 1, indent)?;
        }
        Ok(())
    }

    pub(super) fn scalar_value(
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
                let left = self.plan_scalar(indent + 1)?;
                writeln!(out, "{pad}do")?;
                out.push_str(&left.setup);
                writeln!(out, "{pad}    local value = {}", left.value)?;
                writeln!(out, "{pad}    if value == nil then")?;
                self.scalar_value(indent + 2, out, target)?;
                writeln!(out, "{pad}    else")?;
                write_value(out, &format!("{pad}        "), "value")?;
                writeln!(out, "{pad}    end")?;
                writeln!(out, "{pad}end")?;
            }
            Some("select") => {
                self.records.next();
                let scoped = self.begin_if(out, indent)?;
                let inner = "    ".repeat(indent + scoped);
                self.scalar_value(indent + scoped + 1, out, target)?;
                writeln!(out, "{inner}else")?;
                self.scalar_value(indent + scoped + 1, out, target)?;
                writeln!(out, "{inner}end")?;
                if scoped != 0 {
                    writeln!(out, "{pad}end")?;
                }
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
                plan.write_result(out, indent, target)?;
            }
        }
        Ok(())
    }
}
