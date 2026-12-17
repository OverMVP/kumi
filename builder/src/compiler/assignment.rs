use super::*;

impl<'a> Emitter<'a> {
    /// Lower an assignment or `++`/`--` whose value is discarded into a plain Lua statement.
    pub(super) fn effect_statement(&mut self, indent: usize) -> Compile<String> {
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

    pub(super) fn assignment(&mut self, indent: usize, compound: Option<&str>) -> Compile<String> {
        let (mut setup, target) = self.assignment_target(indent)?;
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

    pub(super) fn plan_assignment(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
    ) -> Compile<ScalarPlan> {
        let operator = match (tag, fields) {
            ("assignment", []) => None,
            ("nullish-assignment", []) => Some("??"),
            ("logical-assignment", [operator @ ("and" | "or")])
            | ("compound", [operator @ ("+" | "-" | "*" | "/" | "^" | "..")]) => Some(*operator),
            _ => return Err("Invalid scalar assignment".into()),
        };
        let (preparation, target) = self.assignment_target(indent + 1)?;
        let right = self.plan_scalar(indent + 1)?;
        let pad = "    ".repeat(indent);
        let current = self.temporary();
        let mut setup = format!("{pad}local {current}\n{pad}do\n");
        if !preparation.is_empty() {
            writeln!(setup, "{pad}    {preparation}")?;
        }
        let guard = match operator {
            Some("??") => Some(format!("{current} == nil")),
            Some("and") => Some(current.clone()),
            Some("or") => Some(format!("not {current}")),
            _ => None,
        };
        if operator.is_some() {
            writeln!(setup, "{pad}    {current} = {target}")?;
        }
        if let Some(guard) = guard {
            writeln!(setup, "{pad}    if {guard} then")?;
            right.write_nested_setup(&mut setup)?;
            writeln!(
                setup,
                "{pad}        {current} = {}\n{pad}        {target} = {current}\n{pad}    end",
                right.value
            )?;
        } else {
            setup.push_str(&right.setup);
            let value = match operator {
                Some(operator) => format!("{current} {operator} ({})", right.value),
                None => right.value,
            };
            writeln!(
                setup,
                "{pad}    {current} = {value}\n{pad}    {target} = {current}"
            )?;
        }
        writeln!(setup, "{pad}end")?;
        Ok(ScalarPlan {
            setup,
            value: current,
        })
    }

    pub(super) fn plan_update(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
    ) -> Compile<ScalarPlan> {
        let [operator @ ("+" | "-"), result @ ("old" | "new"), operands @ ..] = fields else {
            return Err("Invalid scalar update".into());
        };
        let mut setup = String::new();
        let target = match (tag, operands) {
            ("update-local", [name]) => identifier(name)?,
            ("update-property" | "update-index", _) => {
                let receiver = self.plan_scalar(indent)?;
                setup.push_str(&receiver.setup);
                let receiver = self.save_operand(&mut setup, &receiver.value, indent)?;
                let key = match (tag, operands) {
                    ("update-property", [key]) => quote(&decode(key)?),
                    ("update-index", []) => {
                        let key = self.plan_scalar(indent)?;
                        setup.push_str(&key.setup);
                        self.save_operand(&mut setup, &key.value, indent)?
                    }
                    _ => return Err("Invalid scalar update target".into()),
                };
                format!("{receiver}[{key}]")
            }
            _ => return Err("Invalid scalar update target".into()),
        };
        let old = self.save_operand(&mut setup, &target, indent)?;
        let new = self.save_operand(&mut setup, &format!("{old} {operator} 1"), indent)?;
        let pad = "    ".repeat(indent);
        writeln!(setup, "{pad}{target} = {new}")?;
        Ok(ScalarPlan {
            setup,
            value: if *result == "old" { old } else { new },
        })
    }
}
