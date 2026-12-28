mod array_loop;
mod assignment;
mod calls;
mod emission_cache;
mod expression;
mod modules;
mod scalar;
mod statements;

use std::collections::BTreeSet;
use std::fmt::Write;
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};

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
    // The frontend numbers bindings per factory. Encode the number, never
    // source text: keys, global names and diagnostics keep their spelling.
    if let Some(digits) = name.strip_prefix('b').filter(|s| {
        s.as_bytes()
            .first()
            .is_some_and(|c| matches!(c, b'1'..=b'9'))
    }) {
        if let Ok(mut id) = digits.parse::<u32>() {
            const ALPHABET: &[u8] =
                b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
            let mut short = String::with_capacity(8);
            short.push_str("v_");
            while id != 0 {
                short.push(ALPHABET[(id % 62) as usize] as char);
                id /= 62;
            }
            return Ok(short);
        }
    }
    let mut bytes = name.bytes();
    if !matches!(bytes.next(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'_'))
        || !bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    {
        return Err(format!("Invalid identifier in compiler input: {name:?}").into());
    }
    Ok(format!("v__{name}"))
}

fn parameters(names: &[&str], receiver: bool, indent: usize) -> Compile<(String, String)> {
    let mut formal = Vec::new();
    if receiver {
        formal.push("self".into());
    }
    let mut prologue = String::new();
    for (index, name) in names.iter().enumerate() {
        if name.starts_with("direct-rest:") {
            if index + 1 != names.len() {
                return Err("Rest parameter must be last".into());
            }
            formal.push("...".into());
            continue;
        }
        let forwarded = name.strip_prefix("forwarded-rest:");
        if let Some(rest) = forwarded.or_else(|| name.strip_prefix("rest:")) {
            if index + 1 != names.len() {
                return Err("Rest parameter must be last".into());
            }
            formal.push("...".into());
            let pad = "    ".repeat(indent);
            let rest = identifier(rest)?;
            writeln!(prologue, "{pad}local {rest} = {{...}}")?;
            if forwarded.is_some() {
                writeln!(prologue, "{pad}local {rest}_count = select(\"#\", ...)")?;
            }
        } else {
            formal.push(identifier(name)?);
        }
    }
    Ok((formal.join(", "), prologue))
}

struct LoopWrapper {
    wrapped: bool,
    has_break: bool,
}

struct Emitter<'a> {
    records: std::str::Lines<'a>,
    collections: bool,
    arrays: bool,
    classes: bool,
    types: bool,
    numbers: bool,
    wow_reads: bool,
    store_views: bool,
    strings: bool,
    tables: bool,
    errors: bool,
    addon_args: bool,
    addon_locale: bool,
    fragments: bool,
    addon_globals: BTreeSet<&'a str>,
    loop_wrappers: Vec<LoopWrapper>,
    temporary: usize,
    lift_operands: bool,
    snapshot_inline_operands: bool,
}

enum ObjectPart<Value = String> {
    Field(Value, Value),
    Spread { source: Value, mode: SpreadMode },
}

impl ObjectPart<ScalarPlan> {
    fn needs_setup(&self) -> bool {
        match self {
            Self::Field(key, value) => !key.setup.is_empty() || !value.setup.is_empty(),
            Self::Spread { source, .. } => !source.setup.is_empty(),
        }
    }
}

enum SpreadMode {
    Present,
    Nullable,
    Structural,
}

enum ArrayPart {
    Value(ScalarPlan),
    Spread(ScalarPlan),
}

struct ScalarPlan {
    setup: String,
    value: String,
}

impl ScalarPlan {
    fn inline(value: String) -> Self {
        Self {
            setup: String::new(),
            value,
        }
    }

    fn write_shifted_setup(&self, out: &mut String, shift: usize) -> Compile<()> {
        let pad = "    ".repeat(shift);
        for line in self.setup.lines() {
            writeln!(out, "{pad}{line}")?;
        }
        Ok(())
    }

    fn write_nested_setup(&self, out: &mut String) -> Compile<()> {
        self.write_shifted_setup(out, 1)
    }

    fn write_result(&self, out: &mut String, indent: usize, target: Option<&str>) -> Compile<()> {
        let pad = "    ".repeat(indent);
        let scoped = !self.setup.is_empty();
        if scoped {
            writeln!(out, "{pad}do")?;
            self.write_nested_setup(out)?;
        }
        let inset = if scoped { "    " } else { "" };
        match target {
            Some(target) => writeln!(out, "{pad}{inset}{target} = {}", self.value)?,
            None => writeln!(out, "{pad}{inset}do return {} end", self.value)?,
        }
        if scoped {
            writeln!(out, "{pad}end")?;
        }
        Ok(())
    }
}

impl<'a> Emitter<'a> {
    fn new(frontend: &'a str, fragments: bool) -> Self {
        Self {
            records: frontend.lines(),
            collections: false,
            arrays: false,
            classes: false,
            types: false,
            numbers: false,
            wow_reads: false,
            store_views: false,
            strings: false,
            tables: false,
            errors: false,
            addon_args: false,
            addon_locale: false,
            fragments,
            addon_globals: BTreeSet::new(),
            loop_wrappers: Vec::new(),
            temporary: 0,
            lift_operands: true,
            snapshot_inline_operands: true,
        }
    }

    /// A point in the record stream to come back to after a lookahead. Flags an expression sets on the way only add
    /// runtime helpers, so rewinding keeps the output correct.
    fn position(&self) -> std::str::Lines<'a> {
        self.records.clone()
    }

    fn rewind(&mut self, position: std::str::Lines<'a>) {
        self.records = position;
    }

    fn record(&mut self) -> Compile<(&'a str, Vec<&'a str>)> {
        let mut parts = self
            .records
            .next()
            .ok_or("Unexpected end of compiler input")?
            .split('\t');
        let tag = parts.next().ok_or("Missing compiler instruction")?;
        Ok((tag, parts.collect()))
    }

    fn project(
        mut self,
        workspace: &Path,
        addon: bool,
        link: Option<&str>,
        plugin: Option<AddonPlugin>,
    ) -> Compile<Vec<u8>> {
        if self.records.next() != Some("kumi-project-1") {
            return Err("Unexpected Kumi project IR version".into());
        }
        let mut out = String::new();
        let mut modules = 0;
        let mut addon_assets = false;
        let mut addon_core = false;
        let mut identity = None;
        let mut fragments = Vec::new();
        loop {
            let (opcode, fields) = self.record()?;
            let mut dependencies = Vec::new();
            self.addon_globals.clear();
            let contents = match (opcode, fields.as_slice()) {
                ("entry", [id])
                    if identity.is_none() && modules > 0 && id.parse::<usize>()? == modules =>
                {
                    break
                }
                ("linked-module", [key, fingerprint])
                    if link.is_some()
                        && identity.is_none()
                        && fingerprint.len() == 64
                        && fingerprint.as_bytes().iter().all(u8::is_ascii_hexdigit) =>
                {
                    identity = Some((quote(&decode(key)?), quote(fingerprint)));
                    continue;
                }
                ("addon-core", [id]) if addon && !addon_core => {
                    let id = id.parse::<usize>()?;
                    if id == 0 || id > modules {
                        return Err("The addon UI core must already be linked".into());
                    }
                    let binding = if self.fragments {
                        "nativeContext.addonUi"
                    } else {
                        "addonUi"
                    };
                    writeln!(out, "{binding} = modules[{id}]")?;
                    addon_core = true;
                    continue;
                }
                ("module", [id]) if id.parse::<usize>()? == modules + 1 => {
                    self.module(modules + 1, &mut dependencies)?
                }
                ("native-signal", [id, source, fingerprint])
                    if id.parse::<usize>()? == modules + 1 =>
                {
                    let signal = crate::native_ir::signal_from_hashes(source, fingerprint)?;
                    crate::native_signal::emit(signal)
                }
                ("direct-tga", [id, input]) if addon && id.parse::<usize>()? == modules + 1 => {
                    let filename = decode(input)?;
                    let input = Path::new(&filename);
                    if !input.starts_with("Assets")
                        || !input
                            .components()
                            .all(|part| matches!(part, Component::Normal(_)))
                    {
                        return Err("Addon asset must be inside Assets".into());
                    }
                    let path = workspace.join(input);
                    let (width, height) = crate::assets::direct_tga_dimensions(&path)
                        .map_err(|error| format!("{filename}: {error}"))?;
                    addon_assets = true;
                    if self.fragments {
                        self.addon_globals.insert("addonTexturePath");
                    }
                    texture_module(&filename, [width, height, width, height])
                }
                ("addon-texture", [id, path, width, height, texture_width, texture_height])
                    if addon && id.parse::<usize>()? == modules + 1 =>
                {
                    let path = decode(path)?;
                    let hash = path.strip_prefix("KumiGenerated/Assets/").and_then(|name| {
                        name.strip_suffix(".tga")
                            .or_else(|| name.strip_suffix(".blp"))
                    });
                    if !hash.is_some_and(|hash| {
                        hash.len() == 64 && hash.as_bytes().iter().all(u8::is_ascii_hexdigit)
                    }) {
                        return Err("Invalid converted addon texture path".into());
                    }
                    let width: u32 = width.parse()?;
                    let height: u32 = height.parse()?;
                    let texture_width: u32 = texture_width.parse()?;
                    let texture_height: u32 = texture_height.parse()?;
                    if width == 0
                        || height == 0
                        || texture_width > crate::assets::MAX_TEXTURE_SIZE
                        || texture_height > crate::assets::MAX_TEXTURE_SIZE
                        || texture_width
                            != width
                                .checked_next_power_of_two()
                                .ok_or("Invalid texture width")?
                        || texture_height
                            != height
                                .checked_next_power_of_two()
                                .ok_or("Invalid texture height")?
                    {
                        return Err("Invalid converted addon texture dimensions".into());
                    }
                    addon_assets = true;
                    if self.fragments {
                        self.addon_globals.insert("addonTexturePath");
                    }
                    texture_module(&path, [width, height, texture_width, texture_height])
                }
                _ => return Err("Unexpected Kumi project module record".into()),
            };
            modules += 1;
            if link.is_some() {
                let (key, fingerprint) = identity.take().ok_or("Missing linked module identity")?;
                writeln!(
                    out,
                    "modules[{modules}] = cachedNativeModule({key}, {fingerprint})"
                )?;
                write!(out, "if modules[{modules}] == nil then\n    modules[{modules}] = initializeNativeModule({key}, {fingerprint}, ")?;
                if self.fragments {
                    if self.addon_globals.contains("addonUi") && !addon_core {
                        return Err(
                            "The addon UI core must be linked before a module captures UI".into(),
                        );
                    }
                    let mut factory = String::from("function(modules, nativeContext)\n");
                    for name in &self.addon_globals {
                        writeln!(factory, "local {name} = nativeContext.{name}")?;
                    }
                    factory.push_str(&contents);
                    factory.push_str("end");
                    let mut arguments = String::new();
                    if dependencies.is_empty() {
                        arguments.push_str(", nil");
                    } else {
                        arguments.push_str(", {");
                        for (index, dependency) in dependencies.into_iter().enumerate() {
                            if index != 0 {
                                arguments.push_str(", ");
                            }
                            write!(arguments, "modules[{dependency}]")?;
                        }
                        arguments.push('}');
                    }
                    arguments.push_str(", nativeContext)\nend\n");
                    fragments.push([
                        key,
                        fingerprint,
                        std::mem::take(&mut out),
                        factory,
                        arguments,
                    ]);
                } else {
                    out.push_str("function()\n");
                    out.push_str(&contents);
                    writeln!(out, "    end)\nend")?;
                }
            } else {
                writeln!(out, "modules[{modules}] = (function()")?;
                out.push_str(&contents);
                writeln!(out, "end)()")?;
            }
        }
        if self.records.next().is_some() {
            return Err("Trailing compiler input".into());
        }
        writeln!(out, "return modules[{modules}]")?;
        let mut bundle = String::from(LUA_HEADER);
        if addon {
            bundle.push_str("local addonName, addonTable = ...\n");
            if let Some(plugin) = plugin {
                bundle.push_str("local addonApp\n");
                if matches!(plugin, AddonPlugin::Embeddable) {
                    bundle.push_str("if type(addonTable) == 'table' and addonTable.ID == addonName and type(addonTable.RegisterPlugin) == 'function' then addonApp = addonTable end\n");
                }
                bundle.push_str("if addonApp == nil then\n    local dependency = C_AddOns.GetAddOnDependencies(addonName)\n    local core = dependency and _G[dependency]\n    addonApp = assert(type(core) == 'table' and core, 'Load the core addon before ' .. addonName)\nend\n");
            } else {
                bundle.push_str("local addonApp = addonTable\n");
            }
            if self.addon_args {
                bundle.push_str("local addonArgs = { ... }\n");
            }
            if self.addon_locale {
                bundle.push_str(
                    "local addonLocale = type(addonApp) == 'table' and addonApp.L or nil\n",
                );
            }
            if addon_core && !self.fragments {
                bundle.push_str("local addonUi\n");
            }
            if addon_assets {
                bundle.push_str("local function addonTexturePath(path)\n    return 'Interface\\\\AddOns\\\\' .. (addonApp.ID or addonName) .. '\\\\' .. path\nend\n");
            }
        }
        if let Some(stamp) = link {
            writeln!(bundle, "local nativeBuild = {}", quote(stamp))?;
            bundle.push_str(include_str!("addon-link.lua"));
        }
        if !self.fragments {
            self.write_helpers(&mut bundle, link.is_some(), false)?;
        }
        bundle.push_str("local modules = {}\n");
        if self.fragments {
            bundle.push_str("local nativeDefinitions = nativeRegistry.definitions\nif nativeDefinitions == nil or nativeRegistry.helpers == nil then error('Missing native Kumi package definitions for ' .. tostring(addonName), 0) end\nlocal nativeContext = { addonName = addonName, addonTable = addonTable, addonApp = addonApp");
            for (enabled, name) in [
                (self.addon_args, "addonArgs"),
                (self.addon_locale, "addonLocale"),
                (addon_assets, "addonTexturePath"),
            ] {
                if enabled {
                    write!(bundle, ", {name} = {name}")?;
                }
            }
            bundle.push_str(" }\n");
            let stamp = link.ok_or("A package fragment requires a linked addon")?;
            let mut prelude = String::from(LUA_HEADER);
            prelude.push_str("local addonName, addonApp = ...\n");
            writeln!(prelude, "local nativeBuild = {}", quote(stamp))?;
            prelude.push_str(include_str!("addon-link.lua"));
            prelude.push_str("if nativeRegistry.definitions ~= nil then error('Duplicate native Kumi package definitions', 0) end\n");
            // Shared factories close over the prelude directly. Private factories
            // bind the same helpers once at load time, keeping hot calls local.
            let helpers = prelude.len();
            self.write_helpers(&mut prelude, true, true)?;
            let bindings = crate::lua_upvalues::helper_bindings(&prelude[helpers..])?;
            bundle.push_str("local nativeHelpers = nativeRegistry.helpers\n");
            for (slot, name) in bindings.iter().enumerate() {
                writeln!(bundle, "local {name} = nativeHelpers[{}]", slot + 1)?;
            }
            writeln!(
                prelude,
                "nativeRegistry.helpers = {{{}}}",
                bindings.join(", ")
            )?;
            prelude.push_str("local definitions = {}\n");
            validate_fragment_lua(&bundle, &prelude, &out, &fragments)?;
            let mut packet = b"kumi-addon-fragments-1\n".to_vec();
            write_field(&mut packet, &bundle)?;
            write_field(&mut packet, &prelude)?;
            write_field(&mut packet, &out)?;
            for module in fragments {
                for field in module {
                    write_field(&mut packet, &field)?;
                }
            }
            return Ok(packet);
        }
        bundle.push_str(&out);
        crate::lua_upvalues::validate(&bundle)?;
        Ok(bundle.into_bytes())
    }

    fn write_helpers(&self, bundle: &mut String, linked: bool, all: bool) -> Compile<()> {
        if all || self.collections {
            if linked {
                bundle.push_str(
                    "local collections = nativeRegistry.collections\nif collections == nil then\n",
                );
            } else {
                bundle.push_str("local collections\n");
            }
            bundle.push_str(include_str!("collections.lua"));
            if linked {
                bundle.push_str("nativeRegistry.collections = collections\nend\n");
            }
        }
        if all || self.arrays {
            bundle.push_str(include_str!("arrays.lua"));
        }
        if all || self.classes || linked && self.types {
            let registry = if linked {
                "nativeRegistry.classPrototypes"
            } else {
                "setmetatable({}, { __mode = 'kv' })"
            };
            writeln!(bundle, "local classPrototypes = {registry}")?;
        }
        if all || self.classes {
            bundle.push_str(include_str!("classes.lua"));
        }
        if all || self.types {
            bundle.push_str("local function valueType(value)\n    local kind = type(value)\n    if kind == 'nil' then return 'undefined' end\n    if kind == 'table' then\n");
            if all || self.classes || linked {
                bundle.push_str("        if classPrototypes[value] then return 'function' end\n");
            }
            bundle.push_str("        return 'object'\n    end\n    return kind\nend\n");
        }
        if all || self.numbers {
            bundle.push_str(include_str!("numbers.lua"));
        }
        if all || self.wow_reads {
            bundle.push_str(include_str!("wow-reads.lua"));
        }
        if all || self.store_views {
            bundle.push_str(include_str!("setup-store.lua"));
        }
        if all || self.strings {
            bundle.push_str(include_str!("strings.lua"));
        }
        if all || self.tables {
            bundle.push_str(include_str!("records.lua"));
        }
        if all || self.errors {
            bundle.push_str(include_str!("errors.lua"));
        }
        Ok(())
    }
}

const LUA_HEADER: &str = "-- Generated by kumi-pack compile. Lua 5.1.\n";

fn validate_fragment_lua(
    header: &str,
    prelude: &str,
    footer: &str,
    fragments: &[[String; 5]],
) -> Compile<()> {
    // The linker can place a factory in either chunk. The helpers in scope
    // differ, so validate both arrangements before publishing the fragment.
    let mut private = header.to_owned();
    let mut shared = prelude.to_owned();
    for (index, [_, _, prefix, factory, suffix]) in fragments.iter().enumerate() {
        private.push_str(prefix);
        private.push_str(factory);
        private.push_str(suffix);
        writeln!(shared, "definitions[{}] = {factory}", index + 1)?;
    }
    private.push_str(footer);
    crate::lua_upvalues::validate(&private).map_err(|error| format!("Addon chunk: {error}"))?;
    crate::lua_upvalues::validate(&shared).map_err(|error| format!("KumiShared.lua: {error}"))?;
    Ok(())
}

fn write_field(packet: &mut Vec<u8>, field: &str) -> Compile<()> {
    packet.extend_from_slice(&u32::try_from(field.len())?.to_le_bytes());
    packet.extend_from_slice(field.as_bytes());
    Ok(())
}

fn texture_module(path: &str, [width, height, texture_width, texture_height]: [u32; 4]) -> String {
    let u_max = f64::from(width) / f64::from(texture_width);
    let v_max = f64::from(height) / f64::from(texture_height);
    format!(
        "return {{ default = {{ path = addonTexturePath({}), width = {width}, height = {height}, uMax = {u_max}, vMax = {v_max} }} }}\n",
        quote(&path.replace('/', "\\")),
    )
}

fn update_number(preparation: &str, target: &str, operator: &str, result: &str) -> String {
    format!("(function() {preparation}local old = {target}; local new = old {operator} 1; {target} = new; return {result} end)()")
}

#[derive(Clone, Copy)]
pub enum AddonPlugin {
    External,
    Embeddable,
}

pub struct ProjectCompile<'a> {
    pub chunks: Vec<(PathBuf, PathBuf)>,
    pub workspace: &'a Path,
    pub sdk: &'a Path,
    pub config: Option<&'a Path>,
    pub source: &'a Path,
    pub output: &'a Path,
    pub check: bool,
    pub addon: bool,
    /// Compile an SDK test fixture: addon semantics plus its declared mock globals.
    pub test: bool,
    pub link: Option<&'a str>,
    pub assets: Option<&'a Path>,
    pub plugin: Option<AddonPlugin>,
    pub fragments: bool,
}

pub fn compile(project: &Path, request: ProjectCompile<'_>) -> Compile<()> {
    let ProjectCompile {
        chunks,
        workspace,
        sdk,
        config,
        source,
        output,
        check,
        addon,
        test,
        link,
        assets,
        plugin,
        fragments,
    } = request;
    let mut command = Command::new("node");
    command
        .current_dir(project)
        .args(["--v8-pool-size=1", "--input-type=module", "-"])
        .arg(source)
        .arg(workspace)
        .arg(sdk)
        .arg(config.unwrap_or_else(|| Path::new("")))
        .arg(match (addon, test) {
            (_, true) => "test",
            (true, false) => "addon",
            (false, false) => "standalone",
        })
        .arg(link.unwrap_or(""))
        .arg(assets.unwrap_or_else(|| Path::new("")))
        .arg(if assets.is_some() {
            std::env::current_exe()?
        } else {
            PathBuf::new()
        })
        .arg(if check { "check" } else { "" })
        .arg(if fragments { "fragments" } else { "" })
        .args(chunks.iter().map(|(path, _)| path))
        .env("UV_THREADPOOL_SIZE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn()?;
    let sent = child
        .stdin
        .take()
        .ok_or("Missing TypeScript frontend stdin")?
        .write_all(include_bytes!("project-front.mjs"));
    let result = child.wait_with_output()?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .trim()
            .to_owned()
            .into());
    }
    sent?;
    if !result.stderr.is_empty() {
        eprint!("{}", String::from_utf8_lossy(&result.stderr));
    }
    let frontend = String::from_utf8(result.stdout)?;
    // Text fields in the IR are hex-encoded. A NUL unambiguously separates entry graphs.
    let graphs = frontend.split('\0');
    if graphs.clone().count() != chunks.len() + 1 {
        return Err("Missing or unexpected Kumi entry graph".into());
    }
    let entries = std::iter::once((source, output)).chain(
        chunks
            .iter()
            .map(|(path, target)| (path.as_path(), target.as_path())),
    );
    let cache = if fragments && addon && !test && !check && plugin.is_none() {
        link.and_then(|stamp| emission_cache::Cache::open(workspace, stamp))
    } else {
        None
    };
    for ((source, output), frontend) in entries.zip(graphs) {
        let emit_started = std::time::Instant::now();
        let entry = cache.as_ref().map(|cache| cache.entry(source, frontend));
        let cached = entry.as_ref().and_then(emission_cache::Entry::read);
        let hit = cached.is_some();
        let lua = if let Some(packet) = cached {
            packet
        } else {
            let packet =
                Emitter::new(frontend, fragments).project(workspace, addon, link, plugin)?;
            if let Some(entry) = entry {
                if let Err(error) = entry.store(&packet) {
                    eprintln!("Kumi emission cache write skipped: {error}");
                }
            }
            packet
        };
        if std::env::var_os("KUMI_BUILD_TIMING").is_some() {
            eprintln!(
                "Kumi Rust emission {} ms{}",
                emit_started.elapsed().as_millis(),
                if hit { " (cached)" } else { "" }
            );
        }
        if fs::read(output).ok().as_deref() != Some(&lua) {
            if check {
                return Err(format!("{} is stale; run kumi-pack compile", output.display()).into());
            }
            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent)?;
            }
            let temporary = output.with_extension(format!("lua.{}.tmp", std::process::id()));
            let published =
                fs::write(&temporary, lua).and_then(|()| fs::rename(&temporary, output));
            if published.is_err() {
                let _ = fs::remove_file(&temporary);
            }
            published?;
        }
        println!("{} -> {}", source.display(), output.display());
    }
    Ok(())
}

pub fn emit_native(input: &Path, output: &Path) -> Compile<()> {
    let ir = crate::native_ir::read_signal(input)?;
    let lua = crate::native_signal::emit(ir);
    crate::lua_upvalues::validate(&lua)?;
    fs::write(output, lua)?;
    Ok(())
}

fn validate_method(method: &str) -> Compile<()> {
    identifier(method)?;
    // WoW's typed native methods have identifier names. Reject Lua keywords.
    if matches!(
        method,
        "and"
            | "break"
            | "do"
            | "else"
            | "elseif"
            | "end"
            | "false"
            | "for"
            | "function"
            | "if"
            | "in"
            | "local"
            | "nil"
            | "not"
            | "or"
            | "repeat"
            | "return"
            | "then"
            | "true"
            | "until"
            | "while"
    ) {
        return Err("Invalid native method name in compiler input".into());
    }
    Ok(())
}

fn is_scalar_operator(tag: &str) -> bool {
    matches!(
        tag,
        "binary"
            | "lua-modulo"
            | "not"
            | "negate"
            | "nullish-or"
            | "select-truthy"
            | "select-else-truthy"
    )
}

fn is_scalar_access(tag: &str) -> bool {
    matches!(
        tag,
        "property"
            | "has-property"
            | "optional-property"
            | "array-index"
            | "table-index"
            | "optional-index"
            | "optional-array-index"
            | "array-length"
            | "string-length"
            | "optional-length"
    )
}

/// A bare Lua name can be read more than once without invoking a getter or another metamethod.
fn simple_name(expression: &str) -> bool {
    let mut bytes = expression.bytes();
    bytes
        .next()
        .is_some_and(|byte| byte.is_ascii_alphabetic() || byte == b'_')
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        && !matches!(expression, "nil" | "true" | "false")
}

/// A value whose evaluation runs no code: a bare name, a literal, nil or a boolean.
fn plain_value(expression: &str) -> bool {
    simple_name(expression)
        || simple_literal(expression)
        || matches!(expression, "nil" | "true" | "false")
}

/// A number or plain string literal.
fn simple_literal(expression: &str) -> bool {
    let bytes = expression.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    if bytes[0] == b'"' {
        return bytes.len() >= 2
            && bytes[bytes.len() - 1] == b'"'
            && !expression[1..bytes.len() - 1].contains(['"', '\\']);
    }
    expression.parse::<f64>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn operand_fallback_preserves_small_siblings() {
        // The large function has one free local slot, but the update needs two.
        let mut ir = String::from("function\t-\tlarge");
        for index in 0..199 {
            write!(ir, "\targ{index}").unwrap();
        }
        let update = "\nblock\t1\nreturn\nupdate-local\t+\told\targ0\n";
        ir.push_str(update);
        ir.push_str("function\t-\tsmall\targ0");
        ir.push_str(update);
        ir.push_str("end-module\n");
        let lua = Emitter::new(&ir, false).module(1, &mut Vec::new()).unwrap();
        let (large, small) = lua.split_once("v__small = function").unwrap();
        assert!(large.contains("(function() local old"));
        assert!(small.contains("local __op"));
        assert!(!small.contains("(function() local old"));
        assert!(crate::lua_upvalues::fits_operand_budget(&lua, 0));
    }

    #[test]
    fn compact_bindings_remain_unique_across_large_graphs() {
        let mut names = BTreeSet::new();
        for id in 1..=16_384 {
            let name = identifier(&format!("b{id}")).unwrap();
            assert!(simple_name(&name) && name.starts_with("v_"));
            assert!(names.insert(name));
        }
        for legacy in ["b", "b01", "a", "Z", "self"] {
            assert!(names.insert(identifier(legacy).unwrap()));
        }
        assert!(identifier("b+1").is_err());
    }
}
