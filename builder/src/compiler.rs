use std::fmt::Write;
use std::fs;
use std::path::Path;
use std::process::Command;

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
        return Err("Invalid identifier in compiler input".into());
    }
    Ok(format!("v_{name}"))
}

struct Emitter<'a> {
    records: std::str::Lines<'a>,
}

impl<'a> Emitter<'a> {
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
            ("number", [value]) if value.parse::<f64>().is_ok_and(f64::is_finite) => {
                Ok((*value).into())
            }
            ("string", [value]) => Ok(quote(&decode(value)?)),
            ("ref", [name]) => identifier(name),
            ("property", [key]) => Ok(format!(
                "({})[{}]",
                self.expression(indent)?,
                quote(&decode(key)?)
            )),
            ("call", [count]) => {
                let target = self.expression(indent)?;
                let mut arguments = Vec::new();
                for _ in 0..count.parse::<usize>()? {
                    arguments.push(self.expression(indent)?);
                }
                Ok(format!("{target}({})", arguments.join(", ")))
            }
            ("object", [count]) => {
                let mut fields = Vec::new();
                for _ in 0..count.parse::<usize>()? {
                    let (tag, args) = self.record()?;
                    let ("field", [key]) = (tag, args.as_slice()) else {
                        return Err("Expected object field".into());
                    };
                    fields.push(format!(
                        "[{}] = {}",
                        quote(&decode(key)?),
                        self.expression(indent)?
                    ));
                }
                Ok(format!("{{ {} }}", fields.join(", ")))
            }
            ("arrow", names) => {
                let names = names
                    .iter()
                    .map(|name| identifier(name))
                    .collect::<Compile<Vec<_>>>()?
                    .join(", ");
                Ok(format!(
                    "function({names})\n{}{pad}end",
                    self.block(indent + 1)?
                ))
            }
            ("select", []) => {
                let condition = self.expression(indent)?;
                let then_value = self.expression(indent)?;
                let else_value = self.expression(indent)?;
                Ok(format!("(function() if {condition} then return {then_value} else return {else_value} end end)()"))
            }
            ("binary", [operator @ ("==" | "~=")]) => {
                let left = self.expression(indent)?;
                let right = self.expression(indent)?;
                Ok(format!("({left} {operator} {right})"))
            }
            _ => Err(format!("Unknown compiler expression '{tag}'").into()),
        }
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
                    // A Lua 5.1 return must be the final statement in its block.
                    writeln!(out, "{pad}do return {} end", self.expression(indent)?)?;
                }
                ("assign", [name]) => writeln!(
                    out,
                    "{pad}{} = {}",
                    identifier(name)?,
                    self.expression(indent)?
                )?,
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
                _ => return Err(format!("Unknown compiler statement '{tag}'").into()),
            }
        }
        Ok(out)
    }

    fn module(mut self) -> Compile<String> {
        if self.records.next() != Some("kumi-ts-1") {
            return Err("Unexpected TypeScript frontend version".into());
        }
        let mut locals = Vec::new();
        let mut exports = String::new();
        let mut functions = String::new();
        loop {
            let (tag, args) = self.record()?;
            match (tag, args.as_slice()) {
                ("end", []) => break,
                ("function", [export @ ("0" | "1"), name, parameters @ ..]) => {
                    let local = identifier(name)?;
                    locals.push(local.clone());
                    let parameters = parameters
                        .iter()
                        .map(|name| identifier(name))
                        .collect::<Compile<Vec<_>>>()?
                        .join(", ");
                    writeln!(functions, "{local} = function({parameters})")?;
                    functions.push_str(&self.block(1)?);
                    functions.push_str("end\n");
                    if *export == "1" {
                        writeln!(exports, "module[{}] = {local}", quote(name))?;
                    }
                }
                _ => return Err(format!("Unknown module instruction '{tag}'").into()),
            }
        }
        if self.records.next().is_some() {
            return Err("Trailing compiler input".into());
        }
        let mut out = String::from("-- Generated by kumi-pack compile.\nlocal module = {}\n");
        for local in locals {
            writeln!(out, "local {local}")?;
        }
        out.push_str(&functions);
        out.push_str(&exports);
        out.push_str("return module\n");
        Ok(out)
    }
}

pub fn compile(project: &Path, source: &Path, output: &Path, check: bool) -> Compile<()> {
    let result = Command::new("node")
        .current_dir(project)
        .args([
            "--input-type=module",
            "-e",
            include_str!("ts-front.mjs"),
            "--",
        ])
        .arg(source)
        .output()?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .trim()
            .to_owned()
            .into());
    }
    let frontend = String::from_utf8(result.stdout)?;
    let lua = Emitter {
        records: frontend.lines(),
    }
    .module()?;
    if fs::read_to_string(output).ok().as_deref() != Some(&lua) {
        if check {
            return Err(format!("{} is stale; run kumi-pack compile", output.display()).into());
        }
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(output, lua)?;
    }
    println!("{} -> {}", source.display(), output.display());
    Ok(())
}

pub fn emit_native(input: &Path, output: &Path) -> Compile<()> {
    let ir = crate::native_ir::read_signal(input)?;
    let lua = crate::native_signal::emit(ir);
    fs::write(output, lua)?;
    Ok(())
}
