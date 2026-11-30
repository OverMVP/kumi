use crate::lua_data::{self, Table};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::Path;

pub const DIRECTORY: &str = "blizzard_apidocumentationgenerated";
const TOC: &str = "blizzard_apidocumentationgenerated.toc";

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

pub fn load(directory: &Path) -> io::Result<Vec<Table>> {
    let mut files = BTreeMap::new();
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if entry.file_type()?.is_file() {
            files.insert(name, entry.path());
        }
    }
    let toc = files.get(TOC).ok_or_else(|| {
        invalid(format!(
            "Missing Blizzard API TOC in {}",
            directory.display()
        ))
    })?;
    let text = fs::read_to_string(toc)?;
    let listed: Vec<_> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.starts_with('#') && line.to_ascii_lowercase().ends_with(".lua"))
        .collect();
    let missing: Vec<_> = listed
        .iter()
        .filter(|line| !files.contains_key(&line.to_ascii_lowercase()))
        .collect();
    if !missing.is_empty() {
        return Err(invalid(format!(
            "Incomplete Blizzard API documentation ({} missing): {:?}",
            missing.len(),
            &missing[..missing.len().min(8)]
        )));
    }
    if listed.is_empty() {
        return Err(invalid("The Blizzard API TOC lists no Lua documentation"));
    }
    listed
        .into_iter()
        .map(|line| {
            let path = &files[&line.to_ascii_lowercase()];
            let data = fs::read_to_string(path)?;
            lua_data::documentation(&data)
                .map_err(|error| invalid(format!("{}: {error}", path.display())))
        })
        .collect()
}

fn identifier(name: &str) -> bool {
    let mut chars = name.bytes();
    chars
        .next()
        .is_some_and(|b| b.is_ascii_alphabetic() || b == b'_')
        && chars.all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn argument_name(field: &Table, used: &mut BTreeSet<String>, index: usize) -> String {
    let name = field.text("Name").unwrap_or("value");
    let name = if identifier(name) { name } else { "value" };
    let mut result = if matches!(
        name,
        "this"
            | "class"
            | "default"
            | "function"
            | "new"
            | "const"
            | "var"
            | "let"
            | "import"
            | "export"
            | "return"
            | "switch"
            | "case"
            | "in"
            | "enum"
            | "delete"
            | "if"
            | "else"
            | "for"
            | "while"
            | "do"
            | "try"
            | "catch"
            | "throw"
            | "finally"
            | "extends"
            | "typeof"
            | "yield"
            | "await"
            | "static"
            | "with"
            | "void"
            | "break"
            | "continue"
            | "debugger"
            | "null"
            | "true"
            | "false"
            | "instanceof"
            | "super"
            | "private"
            | "protected"
            | "public"
            | "package"
            | "interface"
            | "implements"
            | "arguments"
            | "eval"
    ) {
        format!("_{name}")
    } else {
        name.to_owned()
    };
    while !used.insert(result.clone()) {
        let _ = write!(result, "{}", index + 1);
    }
    result
}

const WIDGETS: &[(&str, &[&str])] = &[
    (
        "SimpleObject",
        &["SimpleObjectAPI", "SimpleFrameScriptObjectAPI"],
    ),
    ("SimpleRegion", &["SimpleRegionAPI", "SimpleObject"]),
    (
        "SimpleFrame",
        &[
            "SimpleFrameAPI",
            "SimpleRegion",
            "SimpleScriptRegionAPI",
            "SimpleScriptRegionResizingAPI",
        ],
    ),
    ("SimpleButton", &["SimpleButtonAPI", "SimpleFrame"]),
    ("SimpleCheckbox", &["SimpleCheckboxAPI", "SimpleButton"]),
    ("SimpleFontString", &["SimpleFontStringAPI", "SimpleRegion"]),
    (
        "SimpleTexture",
        &["SimpleTextureAPI", "SimpleTextureBaseAPI", "SimpleRegion"],
    ),
    (
        "SimpleMaskTexture",
        &[
            "SimpleMaskTextureAPI",
            "SimpleTextureBaseAPI",
            "SimpleRegion",
        ],
    ),
    (
        "SimpleLine",
        &["SimpleLineAPI", "SimpleTextureBaseAPI", "SimpleRegion"],
    ),
    ("SimpleFont", &["SimpleFontAPI", "SimpleObject"]),
    ("SimpleEditBox", &["SimpleEditBoxAPI", "SimpleFrame"]),
    ("SimpleSlider", &["SimpleSliderAPI", "SimpleFrame"]),
    ("SimpleStatusBar", &["SimpleStatusBarAPI", "SimpleFrame"]),
    (
        "SimpleScrollFrame",
        &["SimpleScrollFrameAPI", "SimpleFrame"],
    ),
    (
        "SimpleMessageFrame",
        &["SimpleMessageFrameAPI", "SimpleFrame"],
    ),
    ("SimpleModel", &["SimpleModelAPI", "SimpleFrame"]),
    ("SimpleHTML", &["SimpleHTMLAPI", "SimpleFrame"]),
    ("Cooldown", &["FrameAPICooldown", "SimpleFrame"]),
    ("GameTooltip", &["FrameAPITooltip", "SimpleFrame"]),
];

struct Types<'a> {
    named: BTreeMap<&'a str, &'a Table>,
    methods: BTreeMap<&'a str, &'a Table>,
    unknown: BTreeSet<String>,
}

impl Types<'_> {
    fn value(&mut self, name: &str, field: &Table) -> String {
        match name {
            "number" | "luaIndex" | "uiUnit" | "fileID" | "textureFileID" | "time_t" | "Seconds"
            | "Milliseconds" | "ClubId" | "BigUInteger" | "FrameAlpha" | "UnitCastBarID" => "number".into(),
            "bool" | "boolean" => "boolean".into(),
            "string" | "cstring" | "stringView" | "WOWGUID" | "UnitToken" | "UnitTokenVariant"
            | "textureKit" | "textureAtlas" | "SimpleButtonStateToken" => "string".into(),
            "SpellIdentifier" => "number | string".into(),
            "DrawLayer" => r#""BACKGROUND" | "BORDER" | "ARTWORK" | "OVERLAY" | "HIGHLIGHT""#.into(),
            "FramePoint" => r#""TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT""#.into(),
            "table" | "LuaValueVariant" if field.text("InnerType").is_some() => {
                format!("({})[]", self.value(field.text("InnerType").unwrap(), &Table::default()))
            }
            "table" => "Record<string | number, unknown>".into(),
            "function" | "LuaFunction" => "(this: void, ...args: never[]) => unknown".into(),
            "LuaValueVariant" | "LuaValue" | "any" | "userdata" => "unknown".into(),
            "void" | "nil" => "undefined".into(),
            _ if WIDGETS.iter().any(|(widget, _)| *widget == name) => name.into(),
            _ if self.methods.contains_key(name) => name.into(),
            _ if self.methods.contains_key(format!("{name}API").as_str()) => format!("{name}API"),
            _ if self.named.contains_key(name) => format!("Data_{name}"),
            _ => {
                self.unknown.insert(name.to_owned());
                "unknown".into()
            }
        }
    }

    fn field(&mut self, field: &Table, secret: bool, nilable: bool) -> String {
        let value = self.value(field.text("Type").unwrap_or("any"), field);
        if value == "unknown" {
            return value;
        }
        let secret = (secret || field.flag("ConditionalSecret") || field.flag("SecretValue"))
            && !field.flag("NeverSecret");
        let value = if secret {
            format!("{value} | SecretValue<{value}>")
        } else {
            value
        };
        if nilable {
            format!("{value} | undefined")
        } else {
            value
        }
    }

    fn tuple(&mut self, fields: &[&Table], secret: bool, may_return_nothing: bool) -> String {
        let last_required = fields
            .iter()
            .rposition(|field| !field.flag("Nilable") && !field.has("Default"));
        let mut used = BTreeSet::new();
        fields
            .iter()
            .enumerate()
            .map(|(index, field)| {
                let name = argument_name(field, &mut used, index);
                let value = self.field(field, secret, may_return_nothing || field.flag("Nilable"));
                let optional = last_required.is_none_or(|last| index > last) && !may_return_nothing;
                if field.has("StrideIndex") {
                    // A homogeneous Lua variadic return is represented as a rest tuple.
                    format!("...{name}: ({value})[]")
                } else {
                    format!("{name}{}: {value}", if optional { "?" } else { "" })
                }
            })
            .collect::<Vec<_>>()
            .join(", ")
    }

    fn method(&mut self, item: &Table, owner: &str) -> String {
        let args: Vec<_> = item.list("Arguments").collect();
        let returns: Vec<_> = item.list("Returns").collect();
        let conditional = secret_rule(item);
        let may_return_nothing = item.flag("MayReturnNothing");
        let mut arguments = self.tuple(&args, false, false);
        arguments.insert_str(
            0,
            &format!(
                "this: {owner}{}",
                if arguments.is_empty() { "" } else { ", " }
            ),
        );
        let returns = match returns.as_slice() {
            [] => "void".to_owned(),
            [only] if !only.has("StrideIndex") => self.field(
                only,
                conditional,
                may_return_nothing || only.flag("Nilable"),
            ),
            _ => {
                let stride_count = returns
                    .iter()
                    .filter(|field| field.has("StrideIndex"))
                    .count();
                let fixed = returns
                    .iter()
                    .copied()
                    .take_while(|field| !field.has("StrideIndex"))
                    .collect::<Vec<_>>();
                let tuple = if stride_count > 1 {
                    let prefix = self.tuple(&fixed, conditional, may_return_nothing);
                    format!(
                        "{prefix}{}...rest: unknown[]",
                        if prefix.is_empty() { "" } else { ", " }
                    )
                } else {
                    self.tuple(&returns, conditional, may_return_nothing)
                };
                format!("LuaMultiReturn<[{tuple}]>")
            }
        };
        let mut result = String::new();
        let mut notes = Vec::new();
        if item.flag("IsProtectedFunction") || item.flag("HasRestrictions") {
            notes.push("Restricted by the WoW client.");
        }
        if conditional {
            notes.push("Can return secret values.");
        }
        if !notes.is_empty() {
            let _ = writeln!(result, "    /** {} */", notes.join(" "));
        }
        let _ = writeln!(
            result,
            "    {:?}({arguments}): {returns};",
            item.text("Name").unwrap()
        );
        result
    }
}

fn secret_rule(item: &Table) -> bool {
    !item.flag("ReturnsNeverSecret")
        && (item.has_prefix("SecretWhen")
            || item.has_prefix("SecretIn")
            || item.has_prefix("SecretReturns")
            || item.flag("SecretPayloads"))
}

pub fn generate(systems: &[Table], origin: &str) -> (String, usize, usize) {
    let mut types = Types {
        named: BTreeMap::new(),
        methods: BTreeMap::new(),
        unknown: BTreeSet::new(),
    };
    let mut functions: BTreeMap<&str, BTreeMap<&str, &Table>> = BTreeMap::new();
    let mut events: BTreeMap<&str, Vec<&Table>> = BTreeMap::new();
    for system in systems {
        for item in system.list("Tables") {
            if let Some(name) = item.text("Name").filter(|name| identifier(name)) {
                types.named.entry(name).or_insert(item);
            }
        }
        let environment = system.text("Environment");
        if environment == Some("Glue") {
            continue;
        }
        if environment != Some("SecureOnly") {
            for event in system.list("Events") {
                if let Some(name) = event.text("LiteralName") {
                    events.entry(name).or_default().push(event);
                }
            }
        }
        if system.text("Type") == Some("ScriptObject") {
            if let Some(name) = system.text("Name").filter(|name| identifier(name)) {
                types.methods.insert(name, system);
            }
        } else if system.text("Type") == Some("System") {
            for item in system.list("Functions") {
                if let Some(name) = item.text("Name") {
                    let namespace = item
                        .text("Namespace")
                        .or_else(|| system.text("Namespace"))
                        .unwrap_or("");
                    functions
                        .entry(namespace)
                        .or_default()
                        .entry(name)
                        .or_insert(item);
                }
            }
        }
    }
    let mut out = format!("// Generated by kumi-pack from {origin}.\n// This file is a compile-time description of Lua, with no JS runtime.\n\n");
    out.push_str("export type LuaMultiReturn<T extends unknown[]> = T & { readonly __tstlMultiReturn: never };\n");
    out.push_str("declare const secret: unique symbol;\nexport type SecretValue<T = unknown> = { readonly [secret]: T };\n\n");
    for (name, item) in types.named.clone() {
        match item.text("Type") {
            Some("Structure") => {
                let _ = writeln!(out, "export interface Data_{name} {{");
                for field in item.list("Fields") {
                    if let Some(key) = field.text("Name") {
                        let optional = if field.flag("Nilable") { "?" } else { "" };
                        let value = types.field(field, false, false);
                        let _ = writeln!(out, "    {key:?}{optional}: {value};");
                    }
                }
                out.push_str("}\n");
            }
            Some("Enumeration") => {
                let _ = writeln!(out, "export type Data_{name} = number;");
            }
            Some("CallbackType") => {
                let args: Vec<_> = item.list("Arguments").collect();
                let args = types.tuple(&args, false, false);
                let _ = writeln!(
                    out,
                    "export type Data_{name} = (this: void{}{}) => void;",
                    if args.is_empty() { "" } else { ", " },
                    args
                );
            }
            _ => {
                let _ = writeln!(out, "export type Data_{name} = unknown;");
            }
        }
    }
    for (name, system) in types.methods.clone() {
        let _ = writeln!(out, "export interface {name} {{");
        for item in system
            .list("Functions")
            .filter(|item| item.text("Name").is_some())
        {
            out.push_str(&types.method(item, "object"));
        }
        out.push_str("}\n");
    }
    let widget_names: BTreeSet<_> = WIDGETS.iter().map(|(name, _)| *name).collect();
    for (name, members) in WIDGETS {
        let available: Vec<_> = members
            .iter()
            .copied()
            .filter(|member| widget_names.contains(member) || types.methods.contains_key(member))
            .collect();
        let _ = writeln!(
            out,
            "export type {name} = {};",
            if available.is_empty() {
                "object".into()
            } else {
                available.join(" & ")
            }
        );
    }
    out.push_str("\nexport interface WoWGlobals {\n");
    for (kind, table) in [("Enumeration", "Enum"), ("Constants", "Constants")] {
        let _ = writeln!(out, "    readonly {table:?}: {{");
        for (name, item) in types.named.clone() {
            if item.text("Type") != Some(kind) {
                continue;
            }
            let _ = writeln!(out, "        readonly {name:?}: {{");
            let mut seen = BTreeSet::new();
            for field in item.list("Fields") {
                if let Some(key) = field.text("Name").filter(|key| seen.insert(*key)) {
                    let value = if kind == "Enumeration" {
                        "number".to_owned()
                    } else {
                        types.field(field, false, false)
                    };
                    let _ = writeln!(out, "            readonly {key:?}: {value};");
                }
            }
            out.push_str("        };\n");
        }
        out.push_str("    };\n");
    }
    let mut count = 0;
    for (scope, items) in functions {
        if !scope.is_empty() {
            let _ = writeln!(out, "    readonly {scope:?}: {{");
        }
        for item in items.into_values() {
            out.push_str(&types.method(item, "void"));
            count += 1;
        }
        if !scope.is_empty() {
            out.push_str("    };\n");
        }
    }
    out.push_str("}\n\nexport interface WoWEventMap {\n");
    for (name, versions) in &events {
        let payload: BTreeSet<_> = versions
            .iter()
            .map(|event| {
                let fields: Vec<_> = event.list("Payload").collect();
                format!("[{}]", types.tuple(&fields, secret_rule(event), false))
            })
            .collect();
        let _ = writeln!(
            out,
            "    {name:?}: {};",
            payload.into_iter().collect::<Vec<_>>().join(" | ")
        );
    }
    out.push_str("}\n");
    if !types.unknown.is_empty() {
        let _ = writeln!(
            out,
            "// Native types without a known TypeScript representation: {}.",
            types.unknown.into_iter().collect::<Vec<_>>().join(", ")
        );
    }
    (out, count, events.len())
}

fn signatures(source: &str) -> BTreeMap<String, String> {
    let mut signatures = BTreeMap::new();
    let mut sections = Vec::new();
    let mut note = "";
    for line in source.lines() {
        let line = line.trim();
        if let Some(name) = line
            .strip_prefix("export interface ")
            .and_then(|line| line.strip_suffix(" {"))
        {
            sections.push(name);
            signatures.insert(name.to_owned(), line.to_owned());
        } else if let Some((name, _)) = line
            .strip_prefix("export type ")
            .and_then(|line| line.split_once(" = "))
        {
            signatures.insert(name.to_owned(), line.to_owned());
        } else if line == "};" || line == "}" {
            sections.pop();
        } else if line.starts_with("/**") {
            note = line;
        } else if let Some((name, _)) = line
            .strip_prefix("readonly ")
            .unwrap_or(line)
            .strip_prefix('"')
            .and_then(|line| line.split_once('"'))
        {
            signatures.insert(
                format!("{}.{name}", sections.join(".")),
                format!("{note}{line}"),
            );
            if line.ends_with(": {") {
                sections.push(name);
            }
            note = "";
        }
    }
    signatures
}

pub fn report_changes(before: &str, after: &str) {
    let old = signatures(before);
    let new = signatures(after);
    let mut added = 0;
    let mut removed = 0;
    let mut changed = 0;
    for name in old
        .keys()
        .chain(new.keys().filter(|name| !old.contains_key(*name)))
    {
        match (old.get(name), new.get(name)) {
            (Some(_), None) => {
                println!("- {name}");
                removed += 1;
            }
            (None, Some(_)) => {
                println!("+ {name}");
                added += 1;
            }
            (Some(old), Some(new)) if old != new => {
                println!("~ {name}");
                changed += 1;
            }
            _ => {}
        }
    }
    println!("WoW API diff: {added} added, {removed} removed, {changed} changed");
}
