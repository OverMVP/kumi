use std::collections::BTreeMap;

#[derive(Debug, Default)]
pub struct Table {
    fields: BTreeMap<String, Value>,
    pub entries: Vec<Value>,
}

#[derive(Debug)]
pub enum Value {
    Text(String),
    Boolean(bool),
    Table(Table),
    Other,
}

impl Value {
    pub fn table(&self) -> Option<&Table> {
        match self {
            Self::Table(table) => Some(table),
            _ => None,
        }
    }
}

impl Table {
    pub fn text(&self, key: &str) -> Option<&str> {
        match self.fields.get(key)? {
            Value::Text(text) => Some(text),
            _ => None,
        }
    }

    pub fn flag(&self, key: &str) -> bool {
        matches!(self.fields.get(key), Some(Value::Boolean(true)))
    }

    pub fn has(&self, key: &str) -> bool {
        self.fields.contains_key(key)
    }

    pub fn has_prefix(&self, prefix: &str) -> bool {
        self.fields
            .iter()
            .any(|(key, value)| key.starts_with(prefix) && !matches!(value, Value::Boolean(false)))
    }

    pub fn list(&self, key: &str) -> impl Iterator<Item = &Table> {
        self.fields
            .get(key)
            .and_then(Value::table)
            .into_iter()
            .flat_map(|table| &table.entries)
            .filter_map(Value::table)
    }
}

#[derive(Debug, PartialEq)]
enum Token {
    Word(String),
    Text(String),
    Punct(u8),
}

fn long_bracket(bytes: &[u8], start: usize) -> Option<(usize, usize)> {
    if bytes.get(start) != Some(&b'[') {
        return None;
    }
    let mut open = start + 1;
    while bytes.get(open) == Some(&b'=') {
        open += 1;
    }
    if bytes.get(open) != Some(&b'[') {
        return None;
    }
    let width = open - start + 1;
    for end in open + 1..bytes.len() {
        let close = bytes.get(end..end + width);
        if close.is_some_and(|part| {
            part[0] == b']'
                && part[width - 1] == b']'
                && part[1..width - 1].iter().all(|byte| *byte == b'=')
        }) {
            return Some((open + 1, end));
        }
    }
    None
}

fn tokens(text: &str) -> Result<Vec<Token>, String> {
    let bytes = text.as_bytes();
    let mut output = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        let start = index;
        let byte = bytes[index];
        index += 1;
        match byte {
            b if b.is_ascii_whitespace() => {}
            b'-' if bytes.get(index) == Some(&b'-') => {
                index += 1;
                if let Some((first, last)) = long_bracket(bytes, index) {
                    index = last + first - index;
                } else {
                    while index < bytes.len() && bytes[index] != b'\n' {
                        index += 1;
                    }
                }
            }
            b'\'' | b'"' => {
                while let Some(next) = bytes.get(index) {
                    if *next == byte {
                        break;
                    }
                    index += if *next == b'\\' { 2 } else { 1 };
                }
                let string = text.get(start + 1..index).ok_or("invalid quoted string")?;
                if index == bytes.len() {
                    return Err("unterminated quoted string".into());
                }
                output.push(Token::Text(string.to_owned()));
                index += 1;
            }
            b'[' if long_bracket(bytes, start).is_some() => {
                let (first, last) = long_bracket(bytes, start).unwrap();
                output.push(Token::Text(text[first..last].to_owned()));
                index = last + first - start;
            }
            b if b.is_ascii_alphanumeric() || b == b'_' => {
                while bytes
                    .get(index)
                    .is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_')
                {
                    index += 1;
                }
                output.push(Token::Word(text[start..index].to_owned()));
            }
            b => output.push(Token::Punct(b)),
        }
    }
    Ok(output)
}

struct Parser<'a> {
    tokens: &'a [Token],
    index: usize,
}

impl Parser<'_> {
    fn punct(&mut self, symbol: u8) -> bool {
        if self.tokens.get(self.index) != Some(&Token::Punct(symbol)) {
            return false;
        }
        self.index += 1;
        true
    }

    fn table(&mut self) -> Result<Table, String> {
        let mut table = Table::default();
        while !self.punct(b'}') {
            if self.index >= self.tokens.len() {
                return Err("unterminated table".into());
            }
            let key = match self.tokens.get(self.index..self.index + 2) {
                Some([Token::Word(key), Token::Punct(b'=')]) => {
                    self.index += 2;
                    Some(key.clone())
                }
                _ => None,
            };
            let value = self.value()?;
            if let Some(key) = key {
                table.fields.insert(key, value);
            } else {
                table.entries.push(value);
            }
            if !self.punct(b',')
                && !self.punct(b';')
                && self.tokens.get(self.index) != Some(&Token::Punct(b'}'))
            {
                return Err(format!(
                    "expected a table separator near token {}",
                    self.index
                ));
            }
        }
        Ok(table)
    }

    fn value(&mut self) -> Result<Value, String> {
        if self.punct(b'{') {
            return self.table().map(Value::Table);
        }
        let start = self.index;
        let mut nesting = 0;
        while let Some(token) = self.tokens.get(self.index) {
            match token {
                Token::Punct(b',' | b';' | b'}') if nesting == 0 => break,
                Token::Punct(b'(' | b'[' | b'{') => nesting += 1,
                Token::Punct(b')' | b']' | b'}') => nesting -= 1,
                _ => {}
            }
            self.index += 1;
        }
        Ok(match &self.tokens[start..self.index] {
            [Token::Text(text)] => Value::Text(text.clone()),
            [Token::Word(word)] if word == "true" => Value::Boolean(true),
            [Token::Word(word)] if word == "false" => Value::Boolean(false),
            [] => return Err("missing table value".into()),
            _ => Value::Other,
        })
    }
}

pub fn documentation(text: &str) -> Result<Table, String> {
    let tokens = tokens(text)?;
    for (index, pattern) in tokens.windows(4).enumerate() {
        if matches!(pattern, [Token::Word(local), Token::Word(_), Token::Punct(b'='), Token::Punct(b'{')] if local == "local")
        {
            let mut parser = Parser {
                tokens: &tokens,
                index: index + 4,
            };
            let table = parser.table()?;
            if table.has("Functions") || table.has("Events") || table.has("Tables") {
                return Ok(table);
            }
        }
    }
    Err("Blizzard documentation table was not found".into())
}
