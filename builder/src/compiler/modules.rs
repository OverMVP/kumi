use super::*;

impl<'a> Emitter<'a> {
    pub(super) fn module(&mut self, id: usize, dependencies: &mut Vec<usize>) -> Compile<String> {
        let start = self.position();
        let first_dependency = dependencies.len();
        let mut isolate_functions = false;
        let output = loop {
            // The linker compares factory bytes across independently compiled chunks.
            self.temporary = 0;
            let output = self.module_body(id, dependencies, isolate_functions)?;
            let factory_locals = if self.fragments {
                2 + self.addon_globals.len()
            } else {
                0
            };
            let needs_budget =
                self.temporary != 0 || output.contains(crate::lua_upvalues::INLINE_OPERAND_PREFIX);
            if !self.snapshot_inline_operands
                || !needs_budget
                || crate::lua_upvalues::fits_operand_budget(&output, factory_locals)
            {
                break output;
            }

            self.rewind(start.clone());
            dependencies.truncate(first_dependency);
            // On a budget miss, retry individual declarations first. A large
            // function should not disable lifting for its siblings.
            if self.lift_operands && self.temporary != 0 && !isolate_functions {
                isolate_functions = true;
                continue;
            }
            isolate_functions = false;
            // First try expression-only snapshots without lifted locals. If those also
            // exceed the budget, keep the legacy expression shape.
            self.snapshot_inline_operands = self.lift_operands && self.temporary != 0;
            self.lift_operands = false;
        };
        self.lift_operands = true;
        self.snapshot_inline_operands = true;
        if !self.fragments {
            return Ok(output);
        }
        // Only generated statements are indented here. quote() escapes all
        // embedded newlines. Preserve line numbers for client stack traces.
        let mut compact = String::with_capacity(output.len());
        for line in output.split_inclusive('\n') {
            let mut rest = line;
            while let Some(tail) = rest.strip_prefix("    ") {
                compact.push('\t');
                rest = tail;
            }
            compact.push_str(rest);
        }
        Ok(compact)
    }

    fn module_body(
        &mut self,
        id: usize,
        dependencies: &mut Vec<usize>,
        isolate_functions: bool,
    ) -> Compile<String> {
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
                    let declaration = functions.len();
                    writeln!(functions, "{local} = function({params})")?;
                    functions.push_str(&prologue);
                    let body = functions.len();
                    let start = self.position();
                    let temporary = self.temporary;
                    functions.push_str(&self.block(1)?);
                    functions.push_str("end\n");
                    if isolate_functions
                        && self.temporary != temporary
                        && !crate::lua_upvalues::fits_operand_budget(&functions[declaration..], 0)
                    {
                        self.rewind(start);
                        self.temporary = temporary;
                        self.lift_operands = false;
                        functions.truncate(body);
                        functions.push_str(&self.block(1)?);
                        functions.push_str("end\n");
                        self.lift_operands = true;
                    }
                    if *export != "-" {
                        writeln!(exports, "module[{}] = {local}", quote(&decode(export)?))?;
                    }
                }
                ("binding" | "class", [export, name]) => {
                    let local = identifier(name)?;
                    if locals.len() >= 190 || locals.contains(&local) {
                        return Err("Invalid or excessive Lua module locals".into());
                    }
                    if tag == "class" {
                        writeln!(initialization, "{local} = {}", self.class_body()?)?;
                    } else {
                        self.plan_scalar(0)?
                            .write_result(&mut initialization, 0, Some(&local))?;
                    }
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
        for group in locals.chunks(12) {
            writeln!(out, "local {}", group.join(", "))?;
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
        let mut keys = Vec::new();
        let mut literal_initializers = true;
        let mut field_lines = String::new();
        for _ in 0..fields.parse::<usize>()? {
            let (operation @ ("class-field" | "define-class-field"), field) = self.record()? else {
                return Err("Expected native instance field".into());
            };
            let [key] = field.as_slice() else {
                return Err("Invalid native instance field".into());
            };
            let literal = matches!(self.next_opcode(), Some("number" | "string"));
            let value = self.expression(2)?;
            let populated = literal || matches!(value.as_str(), "true" | "false");
            literal_initializers &= populated || value == "nil";
            let key = quote(&decode(key)?);
            // A declared field has no accessor of its name, so with accessors present it skips __newindex.
            if operation == "define-class-field" || (accessors && !derived) {
                writeln!(field_lines, "        rawset(self, {key}, {value})")?;
            } else {
                writeln!(field_lines, "        self[{key}] = {value}")?;
            }
            keys.push((key, populated));
        }
        if derived || keys.is_empty() {
            out.push_str("        if self == nil then self = setmetatable({}, prototype) end\n");
        } else {
            let reserve = literal_initializers && keys.iter().any(|(_, populated)| *populated);
            // Within the allocation branch self is nil. A runtime nil operand retains
            // constructor capacity in LuaJIT, including when all resulting slots are absent.
            let empty = if reserve { "self" } else { "nil" };
            let slots = keys
                .iter()
                .filter(|(_, populated)| !reserve || *populated)
                .map(|(key, _)| format!("[{key}] = {empty}"))
                .collect::<Vec<_>>()
                .join(", ");
            writeln!(
                out,
                "        if self == nil then self = setmetatable({{ {slots} }}, prototype) end"
            )?;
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
}
