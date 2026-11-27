use std::collections::{HashMap, HashSet};

const MAX_UPVALUES: usize = 60;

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
    let tokens = tokenize(source);
    let mut parser = Parser {
        tokens,
        cursor: 0,
        scopes: vec![HashMap::new()],
        functions: vec![Function::new(1)],
        next_binding: 0,
    };
    parser.block()?;
    parser.expect("")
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
}

impl Function {
    fn new(line: usize) -> Self {
        Self {
            line,
            upvalues: HashSet::new(),
        }
    }
}

type Parse = Result<(), String>;

struct Parser<'a> {
    tokens: Vec<Token<'a>>,
    cursor: usize,
    scopes: Vec<HashMap<&'a str, Binding>>,
    functions: Vec<Function>,
    next_binding: usize,
}

impl<'a> Parser<'a> {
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
        self.scopes
            .last_mut()
            .expect("active scope")
            .insert(name, binding);
    }

    fn reference(&mut self, name: &str) -> Parse {
        if let Some(binding) = self.scopes.iter().rev().find_map(|scope| scope.get(name)) {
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

    fn scoped_block(&mut self, locals: &[&'a str]) -> Parse {
        self.scopes.push(HashMap::new());
        for &name in locals {
            self.declare(name);
        }
        self.block()?;
        self.scopes.pop();
        Ok(())
    }

    fn statement(&mut self) -> Parse {
        let token = self.peek();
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
                self.scoped_block(&[])?;
                self.expect("end")
            }
            "while" => {
                self.take();
                self.expression()?;
                self.expect("do")?;
                self.scoped_block(&[])?;
                self.expect("end")
            }
            "repeat" => {
                self.take();
                self.scopes.push(HashMap::new());
                self.block()?;
                self.expect("until")?;
                self.expression()?;
                self.scopes.pop();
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
        }
    }

    fn conditional(&mut self) -> Parse {
        loop {
            self.expression()?;
            self.expect("then")?;
            self.scoped_block(&[])?;
            if !self.eat("elseif") {
                break;
            }
        }
        if self.eat("else") {
            self.scoped_block(&[])?;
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
        self.scoped_block(&names)?;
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
        self.functions.push(Function::new(line));
        self.scopes.push(HashMap::new());
        if method {
            self.declare("self");
        }
        self.expect("(")?;
        if !self.is(")") {
            loop {
                if self.eat("...") {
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
        self.scopes.pop();
        self.functions.pop();
        Ok(())
    }

    fn expression_list(&mut self) -> Parse {
        self.expression()?;
        while self.eat(",") {
            self.expression()?;
        }
        Ok(())
    }

    fn expression(&mut self) -> Parse {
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
