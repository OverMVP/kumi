use std::collections::{HashMap, HashSet};

const MAX_UPVALUES: usize = 60;
const MAX_LOCALS: usize = 200;
const MAX_REGISTERS: usize = 250;
pub const LIFTED_OPERAND_PREFIX: &str = "__op";
pub const INLINE_OPERAND_PREFIX: &str = "(select(1, (";

fn is_lifted_operand(name: &str) -> bool {
    name.strip_prefix(LIFTED_OPERAND_PREFIX)
        .is_some_and(|suffix| {
            !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit())
        })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Name,
    Number,
    String,
    Other,
    Eof,
}

#[derive(Clone, Copy)]
struct Token<'a> {
    text: &'a str,
    kind: Kind,
    line: usize,
}

pub fn validate(source: &str) -> Result<(), String> {
    let mut parser = Parser::new(source, None);
    parser.block()?;
    parser.expect("")
}

/// Names visible at the end of the runtime prelude, in stable slot order.
pub fn helper_bindings(source: &str) -> Result<Vec<&str>, String> {
    let mut parser = Parser::new(source, None);
    parser.block()?;
    parser.expect("")?;
    let mut names: Vec<_> = parser.scopes[0].bindings.keys().copied().collect();
    names.sort_unstable();
    Ok(names)
}

pub fn fits_operand_budget(source: &str, factory_locals: usize) -> bool {
    let mut parser = Parser::new(source, Some(factory_locals));
    parser.block().is_ok() && parser.expect("").is_ok() && !parser.operand_budget_exceeded
}

fn long_bracket(input: &[u8], start: usize) -> Option<(usize, usize)> {
    if input.get(start) != Some(&b'[') {
        return None;
    }
    let mut at = start + 1;
    while input.get(at) == Some(&b'=') {
        at += 1;
    }
    (input.get(at) == Some(&b'[')).then_some((at - start - 1, at + 1))
}

fn skip_long(input: &[u8], start: usize, equals: usize) -> usize {
    for at in start..input.len() {
        if input[at] == b']'
            && input.get(at + equals + 1) == Some(&b']')
            && input[at + 1..at + equals + 1]
                .iter()
                .all(|&byte| byte == b'=')
        {
            return at + equals + 2;
        }
    }
    input.len()
}

fn skip_quoted(input: &[u8], start: usize, quote: u8) -> usize {
    let mut at = start + 1;
    while at < input.len() {
        match input[at] {
            b'\\' => at = (at + 2).min(input.len()),
            byte if byte == quote => return at + 1,
            _ => at += 1,
        }
    }
    at
}

fn number_end(input: &[u8], start: usize) -> usize {
    let mut at = start;
    if matches!(input.get(start..start + 2), Some(b"0x" | b"0X")) {
        at += 2;
        while input.get(at).is_some_and(u8::is_ascii_hexdigit) {
            at += 1;
        }
        return at;
    }
    while input.get(at).is_some_and(u8::is_ascii_digit) {
        at += 1;
    }
    if input.get(at) == Some(&b'.') && input.get(at + 1) != Some(&b'.') {
        at += 1;
        while input.get(at).is_some_and(u8::is_ascii_digit) {
            at += 1;
        }
    }
    if matches!(input.get(at), Some(b'e' | b'E')) {
        at += 1;
        if matches!(input.get(at), Some(b'+' | b'-')) {
            at += 1;
        }
        while input.get(at).is_some_and(u8::is_ascii_digit) {
            at += 1;
        }
    }
    at
}

fn tokenize(source: &str) -> Vec<Token<'_>> {
    let input = source.as_bytes();
    let mut tokens = Vec::new();
    let mut at = 0;
    let mut line = 1;
    while let Some(&byte) = input.get(at) {
        let start = at;
        let kind = if byte.is_ascii_whitespace() {
            if byte == b'\n' {
                line += 1;
            }
            at += 1;
            continue;
        } else if input.get(at..at + 2) == Some(b"--") {
            at = match long_bracket(input, at + 2) {
                Some((equals, content)) => skip_long(input, content, equals),
                None => input[at..]
                    .iter()
                    .position(|&ch| ch == b'\n')
                    .map_or(input.len(), |end| at + end),
            };
            line += input[start..at].iter().filter(|&&ch| ch == b'\n').count();
            continue;
        } else if byte == b'\'' || byte == b'"' {
            at = skip_quoted(input, at, byte);
            Kind::String
        } else if let Some((equals, content)) = long_bracket(input, at) {
            at = skip_long(input, content, equals);
            Kind::String
        } else if byte.is_ascii_alphabetic() || byte == b'_' {
            at += 1;
            while input
                .get(at)
                .is_some_and(|ch| ch.is_ascii_alphanumeric() || *ch == b'_')
            {
                at += 1;
            }
            let word = &source[start..at];
            match word {
                "and" | "break" | "do" | "else" | "elseif" | "end" | "false" | "for"
                | "function" | "if" | "in" | "local" | "nil" | "not" | "or" | "repeat"
                | "return" | "then" | "true" | "until" | "while" => Kind::Other,
                _ => Kind::Name,
            }
        } else if byte.is_ascii_digit()
            || byte == b'.' && input.get(at + 1).is_some_and(u8::is_ascii_digit)
        {
            at = number_end(input, at);
            Kind::Number
        } else {
            at += match input.get(at..at + 3) {
                Some(b"...") => 3,
                _ if matches!(
                    input.get(at..at + 2),
                    Some(b".." | b"==" | b"~=" | b"<=" | b">=")
                ) =>
                {
                    2
                }
                _ => source[at..]
                    .chars()
                    .next()
                    .expect("token byte exists")
                    .len_utf8(),
            };
            Kind::Other
        };
        tokens.push(Token {
            text: &source[start..at],
            kind,
            line,
        });
        line += input[start..at].iter().filter(|&&ch| ch == b'\n').count();
    }
    tokens.push(Token {
        text: "",
        kind: Kind::Eof,
        line,
    });
    tokens
}

#[derive(Clone, Copy)]
struct Binding {
    id: usize,
    function: usize,
}

struct Function {
    line: usize,
    upvalues: HashSet<usize>,
    locals: usize,
    operands: usize,
    nested_tokens: usize,
    inline_operands: usize,
}

impl Function {
    fn new(line: usize) -> Self {
        Self {
            line,
            upvalues: HashSet::new(),
            locals: 0,
            operands: 0,
            nested_tokens: 0,
            inline_operands: 0,
        }
    }
}

type Parse = Result<(), String>;

#[derive(Default)]
struct Scope<'a> {
    bindings: HashMap<&'a str, Binding>,
    locals: usize,
    operands: usize,
}

struct BudgetSnapshot {
    cursor: usize,
    locals: usize,
    nested_tokens: usize,
    inline_operands: usize,
    has_lifted_operand: bool,
}

struct Parser<'a> {
    tokens: Vec<Token<'a>>,
    cursor: usize,
    scopes: Vec<Scope<'a>>,
    functions: Vec<Function>,
    next_binding: usize,
    check_operand_budget: bool,
    operand_budget_exceeded: bool,
}

impl<'a> Parser<'a> {
    fn new(source: &'a str, factory_locals: Option<usize>) -> Self {
        let locals = factory_locals.unwrap_or_default();
        let mut function = Function::new(1);
        function.locals = locals;
        Self {
            tokens: tokenize(source),
            cursor: 0,
            scopes: vec![Scope {
                locals,
                ..Scope::default()
            }],
            functions: vec![function],
            next_binding: 0,
            check_operand_budget: factory_locals.is_some(),
            operand_budget_exceeded: locals > MAX_LOCALS,
        }
    }

    fn peek(&self) -> Token<'a> {
        self.tokens[self.cursor]
    }

    fn take(&mut self) -> Token<'a> {
        let token = self.peek();
        if token.kind != Kind::Eof {
            self.cursor += 1;
        }
        token
    }

    fn is(&self, text: &str) -> bool {
        let token = self.peek();
        matches!(token.kind, Kind::Name | Kind::Other | Kind::Eof) && token.text == text
    }

    fn eat(&mut self, text: &str) -> bool {
        if !self.is(text) {
            return false;
        }
        self.take();
        true
    }

    fn expected(&self, what: &str) -> String {
        let found = self.peek();
        format!(
            "Could not check generated Lua at line {}: expected {}, found {:?}",
            found.line, what, found.text
        )
    }

    fn expect(&mut self, text: &str) -> Parse {
        if self.eat(text) {
            Ok(())
        } else {
            Err(self.expected(text))
        }
    }

    fn name(&mut self) -> Result<&'a str, String> {
        if self.peek().kind != Kind::Name {
            return Err(self.expected("a name"));
        }
        Ok(self.take().text)
    }

    fn declare(&mut self, name: &'a str) {
        let binding = Binding {
            id: self.next_binding,
            function: self.functions.len() - 1,
        };
        self.next_binding += 1;
        self.add_locals(1, is_lifted_operand(name) as usize);
        self.scopes
            .last_mut()
            .expect("active scope")
            .bindings
            .insert(name, binding);
    }

    fn add_locals(&mut self, locals: usize, operands: usize) {
        let scope = self.scopes.last_mut().expect("active scope");
        scope.locals += locals;
        scope.operands += operands;
        let function = self.functions.last_mut().expect("active function");
        function.locals += locals;
        function.operands += operands;
        self.operand_budget_exceeded |= function.locals > MAX_LOCALS;
    }

    fn exit_scope(&mut self) {
        let scope = self.scopes.pop().expect("active scope");
        let function = self.functions.last_mut().expect("active function");
        function.locals -= scope.locals;
        function.operands -= scope.operands;
    }

    fn budget_snapshot(&self, declaring_operand: bool) -> Option<BudgetSnapshot> {
        let function = self.functions.last().expect("active function");
        self.check_operand_budget.then_some(BudgetSnapshot {
            cursor: self.cursor,
            locals: function.locals,
            nested_tokens: function.nested_tokens,
            inline_operands: function.inline_operands,
            has_lifted_operand: declaring_operand || function.operands != 0,
        })
    }

    fn check_budget(&mut self, before: Option<BudgetSnapshot>) {
        if let Some(before) = before {
            let function = self.functions.last().expect("active function");
            if !before.has_lifted_operand && before.inline_operands == function.inline_operands {
                return;
            }
            let tokens =
                self.cursor - before.cursor - (function.nested_tokens - before.nested_tokens);
            // Count all syntax in the current expression as potential register use, including
            // argument/result slots. Allow room for the callee and VM bookkeeping.
            self.operand_budget_exceeded |= before.locals + tokens + 4 >= MAX_REGISTERS;
        }
    }

    fn reference(&mut self, name: &str) -> Parse {
        if let Some(binding) = self
            .scopes
            .iter()
            .rev()
            .find_map(|scope| scope.bindings.get(name))
        {
            // Lua passes a captured local through every intervening closure.
            for function in &mut self.functions[binding.function + 1..] {
                function.upvalues.insert(binding.id);
                if function.upvalues.len() > MAX_UPVALUES {
                    return Err(format!(
                        "Lua 5.1 function at generated line {} captures more than {} upvalues",
                        function.line, MAX_UPVALUES
                    ));
                }
            }
        }
        Ok(())
    }

    fn block_end(&self) -> bool {
        ["", "end", "else", "elseif", "until"]
            .into_iter()
            .any(|text| self.is(text))
    }

    fn block(&mut self) -> Parse {
        while !self.block_end() {
            self.statement()?;
        }
        Ok(())
    }

    fn scoped_block(&mut self, locals: &[&'a str], hidden: usize) -> Parse {
        self.scopes.push(Scope::default());
        self.add_locals(hidden, 0);
        for &name in locals {
            self.declare(name);
        }
        self.block()?;
        self.exit_scope();
        Ok(())
    }

    fn statement(&mut self) -> Parse {
        let token = self.peek();
        let budget = match token.text {
            "do" | "while" | "repeat" | "if" | "for" | "function" => None,
            "local" => self.budget_snapshot(is_lifted_operand(self.tokens[self.cursor + 1].text)),
            _ => self.budget_snapshot(false),
        };
        match token.text {
            ";" | "break" => {
                self.take();
                Ok(())
            }
            "local" => {
                self.take();
                self.local()
            }
            "function" => {
                self.take();
                self.named_function(token.line)
            }
            "do" => {
                self.take();
                self.scoped_block(&[], 0)?;
                self.expect("end")
            }
            "while" => {
                self.take();
                self.expression()?;
                self.expect("do")?;
                self.scoped_block(&[], 0)?;
                self.expect("end")
            }
            "repeat" => {
                self.take();
                self.scopes.push(Scope::default());
                self.block()?;
                self.expect("until")?;
                self.expression()?;
                self.exit_scope();
                Ok(())
            }
            "if" => {
                self.take();
                self.conditional()
            }
            "for" => {
                self.take();
                self.for_loop()
            }
            "return" => {
                self.take();
                if !self.block_end() && !self.is(";") {
                    self.expression_list()?;
                }
                Ok(())
            }
            _ => {
                self.prefix()?;
                while self.eat(",") {
                    self.prefix()?;
                }
                if self.eat("=") {
                    self.expression_list()?;
                }
                Ok(())
            }
        }?;
        self.check_budget(budget);
        Ok(())
    }

    fn conditional(&mut self) -> Parse {
        loop {
            self.expression()?;
            self.expect("then")?;
            self.scoped_block(&[], 0)?;
            if !self.eat("elseif") {
                break;
            }
        }
        if self.eat("else") {
            self.scoped_block(&[], 0)?;
        }
        self.expect("end")
    }

    fn names(&mut self) -> Result<Vec<&'a str>, String> {
        let mut names = vec![self.name()?];
        while self.eat(",") {
            names.push(self.name()?);
        }
        Ok(names)
    }

    fn for_loop(&mut self) -> Parse {
        let names = self.names()?;
        if !self.eat("=") {
            self.expect("in")?;
        }
        self.expression_list()?;
        self.expect("do")?;
        // Lua reserves three control variables for both forms of for.
        self.scoped_block(&names, 3)?;
        self.expect("end")
    }

    fn local(&mut self) -> Parse {
        let token = self.peek();
        if self.eat("function") {
            let name = self.name()?;
            self.declare(name);
            return self.function(token.line, false);
        }
        let names = self.names()?;
        if self.eat("=") {
            self.expression_list()?;
        }
        for name in names {
            self.declare(name);
        }
        Ok(())
    }

    fn named_function(&mut self, line: usize) -> Parse {
        let name = self.name()?;
        self.reference(name)?;
        while self.eat(".") {
            self.name()?;
        }
        let method = self.eat(":");
        if method {
            self.name()?;
        }
        self.function(line, method)
    }

    fn function(&mut self, line: usize, method: bool) -> Parse {
        let start = self.cursor;
        self.functions.push(Function::new(line));
        self.scopes.push(Scope::default());
        if method {
            self.declare("self");
        }
        self.expect("(")?;
        if !self.is(")") {
            loop {
                if self.eat("...") {
                    // Lua 5.1 can reserve an implicit arg local in variadic functions.
                    self.add_locals(1, 0);
                    break;
                }
                let name = self.name()?;
                self.declare(name);
                if !self.eat(",") {
                    break;
                }
            }
        }
        self.expect(")")?;
        self.block()?;
        self.expect("end")?;
        self.exit_scope();
        self.functions.pop();
        self.functions
            .last_mut()
            .expect("outer function")
            .nested_tokens += self.cursor - start;
        Ok(())
    }

    fn expression_list(&mut self) -> Parse {
        let budget = self.budget_snapshot(false);
        self.expression()?;
        while self.eat(",") {
            self.expression()?;
        }
        self.check_budget(budget);
        Ok(())
    }

    fn expression(&mut self) -> Parse {
        let budget = self.budget_snapshot(false);
        self.term()?;
        while matches!(self.peek().kind, Kind::Other)
            && matches!(
                self.peek().text,
                "+" | "-"
                    | "*"
                    | "/"
                    | "%"
                    | "^"
                    | ".."
                    | "<"
                    | ">"
                    | "<="
                    | ">="
                    | "=="
                    | "~="
                    | "and"
                    | "or"
            )
        {
            self.take();
            self.term()?;
        }
        self.check_budget(budget);
        Ok(())
    }

    fn term(&mut self) -> Parse {
        while self.eat("not") || self.eat("#") || self.eat("-") {}
        let token = self.peek();
        if self.eat("function") {
            return self.function(token.line, false);
        }
        if self.is("{") {
            return self.table();
        }
        if matches!(token.kind, Kind::Number | Kind::String)
            || self.is("true")
            || self.is("false")
            || self.is("nil")
            || self.is("...")
        {
            self.take();
            return Ok(());
        }
        self.prefix()
    }

    fn prefix(&mut self) -> Parse {
        if self.eat("(") {
            self.expression()?;
            self.expect(")")?;
        } else {
            let name = self.name()?;
            if self.check_operand_budget
                && name == "select"
                && matches!(
                    self.tokens.get(self.cursor..self.cursor + 7),
                    Some([open, index, comma, value_open, name, value_close, close])
                        if [open.text, index.text, comma.text, value_open.text, value_close.text, close.text]
                            == ["(", "1", ",", "(", ")", ")"] && name.kind == Kind::Name && name.text.starts_with("v_")
                )
            {
                self.functions
                    .last_mut()
                    .expect("active function")
                    .inline_operands += 1;
            }
            self.reference(name)?;
        }
        loop {
            if self.eat("[") {
                self.expression()?;
                self.expect("]")?;
            } else if self.eat(".") {
                self.name()?;
            } else if self.eat(":") {
                self.name()?;
                self.arguments()?;
            } else if self.is("(") || self.is("{") || self.peek().kind == Kind::String {
                self.arguments()?;
            } else {
                return Ok(());
            }
        }
    }

    fn arguments(&mut self) -> Parse {
        if self.eat("(") {
            if !self.is(")") {
                self.expression_list()?;
            }
            return self.expect(")");
        }
        if self.is("{") {
            return self.table();
        }
        if self.peek().kind == Kind::String {
            self.take();
            return Ok(());
        }
        Err(self.expected("function arguments"))
    }

    fn table(&mut self) -> Parse {
        self.expect("{")?;
        while !self.is("}") {
            if self.eat("[") {
                self.expression()?;
                self.expect("]")?;
                self.expect("=")?;
            } else if self.peek().kind == Kind::Name && self.tokens[self.cursor + 1].text == "=" {
                self.take();
                self.take();
            }
            self.expression()?;
            if !self.eat(",") && !self.eat(";") {
                break;
            }
        }
        self.expect("}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(count: usize) -> Vec<String> {
        (1..=count).map(|index| format!("value{index}")).collect()
    }

    #[test]
    fn operand_budget_counts_loop_and_variadic_locals() {
        for count in [194, 195] {
            let locals = names(count).join(", ");
            let lua = format!(
                "return function(...)\nlocal {locals}\nfor index = 1, 1 do\nlocal __op1 = 1\nend\nend"
            );
            assert_eq!(fits_operand_budget(&lua, 0), count == 194);
        }
    }

    #[test]
    fn operand_budget_counts_enclosing_call_for_inline_snapshot() {
        let locals = names(198).join(", ");
        let arguments = vec!["0"; 28].join(", ");
        let unsafe_lua =
            format!("local v_value, {locals}\nreturn sink({arguments}, (select(1, (v_value))))");
        let legacy_lua = format!("local v_value, {locals}\nreturn sink({arguments}, v_value)");
        assert!(!fits_operand_budget(&unsafe_lua, 0));
        assert!(fits_operand_budget(&legacy_lua, 0));
        assert!(fits_operand_budget(
            "local v_value\nreturn sink((select(1, (v_value))))",
            0
        ));
    }

    #[test]
    fn accepts_sixty_and_reports_the_next_capture() {
        for count in [60, 61] {
            let locals = names(count).join(", ");
            let source = format!("local {locals}\nreturn function() return {locals} end");
            let actual = validate(&source);
            if count == 60 {
                assert_eq!(actual, Ok(()));
            } else {
                assert_eq!(
                    actual,
                    Err(
                        "Lua 5.1 function at generated line 2 captures more than 60 upvalues"
                            .into()
                    )
                );
            }
        }
    }

    #[test]
    fn counts_captures_propagated_through_nested_closures() {
        let locals = names(61);
        let source = format!(
            "local {}\nreturn function()\n  return function() return {} end, function() return {} end\nend",
            locals.join(", "),
            locals[..30].join(", "),
            locals[30..].join(", "),
        );
        assert_eq!(
            validate(&source),
            Err("Lua 5.1 function at generated line 2 captures more than 60 upvalues".into())
        );
    }

    #[test]
    fn keeps_function_parameters_and_block_locals_out_of_the_outer_capture_count() {
        let outer = names(60).join(", ");
        let source = format!(
            "local {outer}, shadowed\nreturn function(shadowed)\n\
            do local value1 = external; local read = function() return value1, shadowed end end\n\
            for index = 1, 5 do local item = function() return index end end\n\
            repeat local done = check() until done\n\
            return {outer}, shadowed, object.value1, {{value2 = [=[function end]=]}}, 'x'\nend"
        );
        assert_eq!(validate(&source), Ok(()));
    }
}
