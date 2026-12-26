use super::*;

impl<'a> Emitter<'a> {
    pub(super) fn call(&mut self, tag: &str, args: &[&str], indent: usize) -> Compile<String> {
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
        if matches!(
            (tag, args),
            ("array-push" | "array-push-present" | "array-pop", [])
        ) {
            self.arrays = true;
            let array = self.expression(indent)?;
            return if tag != "array-pop" {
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
    fn direct_optional_call(
        &mut self,
        tag: &str,
        fields: &[&str],
        indent: usize,
    ) -> Compile<Option<String>> {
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
            ("optional-member-call", [count, key, convention @ ("self" | "free"), "receiver"]) => {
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
                Ok(Some(format!(
                    "({receiver} and {member}({}))",
                    args.join(", ")
                )))
            }
            _ => Ok(None),
        }
    }

    pub(super) fn optional_call(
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
    fn direct_optional_chain(
        &mut self,
        target: &str,
        steps: usize,
        indent: usize,
    ) -> Compile<Option<String>> {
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
                    path = if *kind == "array" {
                        format!("{path}[({key}) + 1]")
                    } else {
                        format!("{path}[{key}]")
                    };
                }
                ("chain-call", ["0" | "1", count]) => {
                    let args = self.arguments(count.parse()?, indent)?.join(", ");
                    path = format!("({path}({args}))");
                }
                (
                    "chain-member",
                    ["0" | "1", guard @ ("0" | "1"), convention @ ("self" | "free"), count, key],
                ) => {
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

    pub(super) fn optional_chain_effect(&mut self, steps: usize, indent: usize) -> Compile<String> {
        // Count the chain receiver against the same local/register budget as lifted operands.
        let target = self.temporary();
        self.optional_chain_steps(steps, indent, "break", &target)
    }

    fn chain_arguments(
        &mut self,
        count: usize,
        indent: usize,
        out: &mut String,
    ) -> Compile<Vec<String>> {
        if !self.lift_operands {
            return self.arguments(count, indent);
        }
        let arguments = self.plan_arguments(count, indent)?;
        self.ordered_operands(out, arguments, indent)
    }

    fn optional_chain_steps(
        &mut self,
        steps: usize,
        indent: usize,
        exit: &str,
        target: &str,
    ) -> Compile<String> {
        let base = self.expression(indent)?;
        let mut out = format!("local {target} = {base}; ");
        for _ in 0..steps {
            let (tag, args) = self.record()?;
            if args.first() == Some(&"1") {
                write!(out, "if {target} == nil then {exit} end; ")?;
            }
            match (tag, args.as_slice()) {
                ("chain-field", ["0" | "1", key]) => {
                    write!(out, "{target} = {target}[{}]; ", quote(&decode(key)?))?;
                }
                ("chain-length", ["0" | "1"]) => write!(out, "{target} = #{target}; ")?,
                ("chain-index", ["0" | "1", kind]) => {
                    let key = self.chain_index(kind, indent, &mut out)?;
                    write!(out, "{target} = {target}[{key}]; ")?;
                }
                ("chain-call", ["0" | "1", count]) => {
                    let args = self
                        .chain_arguments(count.parse()?, indent, &mut out)?
                        .join(", ");
                    write!(out, "{target} = ({target}({args})); ")?;
                }
                ("chain-intrinsic", ["0" | "1", count]) => {
                    let callback = self.expression(indent)?;
                    let mut args = vec![target.into()];
                    args.extend(self.arguments(count.parse()?, indent)?);
                    write!(out, "{target} = ({callback}({})); ", args.join(", "))?;
                }
                (
                    "chain-member" | "chain-index-call",
                    ["0" | "1", guard @ ("0" | "1"), convention @ ("self" | "free"), count, key],
                ) => {
                    let key = if tag == "chain-member" {
                        quote(&decode(key)?)
                    } else {
                        self.chain_index(key, indent, &mut out)?
                    };
                    write!(out, "local callback = {target}[{key}]; ")?;
                    if *guard == "1" {
                        write!(out, "if callback == nil then {exit} end; ")?;
                    }
                    let mut args = self.chain_arguments(count.parse()?, indent, &mut out)?;
                    if *convention == "self" {
                        args.insert(0, target.into());
                    }
                    write!(out, "{target} = (callback({})); ", args.join(", "))?;
                }
                _ => return Err("Invalid native optional chain step".into()),
            }
        }
        Ok(out)
    }

    fn optional_chain_closure(&mut self, steps: usize, indent: usize) -> Compile<String> {
        let body = self.optional_chain_steps(steps, indent, "return nil", "target")?;
        Ok(format!("(function() {body}return target end)()"))
    }

    /// An optional chain that is a whole statement value: closure-free when the path allows, otherwise a `repeat`
    /// block that breaks out on a missing step.
    pub(super) fn optional_chain_value(
        &mut self,
        steps: usize,
        indent: usize,
        out: &mut String,
        target: Option<&str>,
    ) -> Compile<()> {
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
                let body = self.optional_chain_steps(steps, indent + 1, "break", "target")?;
                writeln!(out, "{pad}do local optionalResult; repeat {body}optionalResult = target until true; {target} = optionalResult end")?;
            }
            None => {
                let body = self.optional_chain_steps(steps, indent + 1, "return nil", "target")?;
                writeln!(out, "{pad}do {body}return target end")?;
            }
        }
        Ok(())
    }

    fn chain_index(&mut self, kind: &str, indent: usize, out: &mut String) -> Compile<String> {
        let plan = self.plan_scalar(indent)?;
        out.push_str(&plan.setup);
        let key = plan.value;
        match kind {
            "array" => Ok(format!("({key}) + 1")),
            "table" => Ok(key),
            _ => Err("Invalid native chain index kind".into()),
        }
    }

    pub(super) fn arguments(&mut self, count: usize, indent: usize) -> Compile<Vec<String>> {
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
}
