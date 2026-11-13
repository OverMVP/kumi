use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

fn json(text: &str) -> String {
    let mut result = String::from("\"");
    for character in text.chars() {
        match character {
            '"' => result.push_str("\\\""),
            '\\' => result.push_str("\\\\"),
            '\n' => result.push_str("\\n"),
            '\r' => result.push_str("\\r"),
            '\t' => result.push_str("\\t"),
            c if c.is_control() => result.push_str(&format!("\\u{:04x}", c as u32)),
            c => result.push(c),
        }
    }
    result.push('"');
    result
}

fn normalized(path: &Path) -> io::Result<String> {
    path.to_str()
        .map(|path| path.replace('\\', "/"))
        .ok_or_else(|| io::Error::other("Bundle paths must be UTF-8"))
}

fn write_generated(file: &Path, source: &str, check: bool) -> io::Result<()> {
    if fs::read_to_string(file).ok().as_deref() == Some(source) {
        return Ok(());
    }
    if check {
        return Err(io::Error::other(format!(
            "{} is stale; run kumi-pack build",
            file.display()
        )));
    }
    fs::write(file, source)
}

pub fn generate(
    workspace: &Path,
    project: &Path,
    output: &Path,
    selected: &[String],
    check: bool,
) -> io::Result<BTreeMap<String, PathBuf>> {
    let config = project.join("kumi.config.ts");
    if !config.try_exists()? {
        return Ok(BTreeMap::new());
    }
    let result = Command::new("node")
        .current_dir(project)
        .args(["--input-type=module", "-e"])
        .arg(
            r#"
            import { readFileSync } from "node:fs";
            import { relative, resolve } from "node:path";
            import { pathToFileURL } from "node:url";

            const { default: config } = await import(pathToFileURL(process.argv[1]).href);
            const workspace = process.argv[2];
            const selected = new Set(process.argv.slice(3));
            const seen = new Set();
            const records = [];
            for (const entry of config.build?.imports ?? []) {
                const { bundle, mode } = entry;
                if (typeof bundle !== "string" || !/^[a-z][a-z0-9-]*$/.test(bundle) || seen.has(bundle)) {
                    throw new Error("Invalid or duplicate generated bundle: " + bundle);
                }
                seen.add(bundle);
                if (entry.entry === undefined || !selected.has(bundle)) continue;
                if (entry.entry !== "module" || (mode !== "plugin" && mode !== "embedded")) {
                    throw new Error(bundle + ": expected entry: 'module' and mode: 'plugin' or 'embedded'");
                }
                const manifest = JSON.parse(readFileSync("modules/" + bundle + ".module.json", "utf8"));
                if (mode === "embedded" && manifest.embeddable !== true) {
                    throw new Error(bundle + ": embedding is not supported by its addon manifest");
                }
                const lua = relative(workspace, resolve(manifest.output)).replaceAll("\\", "/");
                const addon = /^plugins\/([^/]+)\//.exec(lua)?.[1];
                if (!addon || !lua.endsWith(".lua")) throw new Error(bundle + ": expected a plugin Lua output");
                const toc = readFileSync(resolve(workspace, "plugins", addon, addon + ".toc"), "utf8");
                const dependencies = (/^##\s*(?:Dependencies|RequiredDeps):[^\S\r\n]*(.*)$/m.exec(toc)?.[1] ?? "")
                    .split(/[,\s]+/).filter(Boolean);
                records.push(bundle, mode, lua, dependencies.join(","));
            }
            process.stdout.write("\0" + records.join("\0") + "\0");
            "#,
        )
        .arg(config)
        .arg(workspace)
        .args(selected)
        .output()?;
    if !result.status.success() {
        return Err(io::Error::other(format!(
            "Could not resolve bundle entries from kumi.config.ts: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        )));
    }
    let text = String::from_utf8(result.stdout).map_err(io::Error::other)?;
    let fields = text
        .split_once('\0')
        .and_then(|(_, text)| text.strip_suffix('\0'))
        .ok_or_else(|| io::Error::other("Invalid bundle configuration output"))?;
    if fields.is_empty() {
        return Ok(BTreeMap::new());
    }
    let fields = fields.split('\0').collect::<Vec<_>>();
    let project_path = project.strip_prefix(workspace).map_err(io::Error::other)?;
    if project_path
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err(io::Error::other(
            "Expected a project path inside the workspace",
        ));
    }
    let directory = output.join("entries");
    if !check {
        fs::create_dir_all(&directory)?;
    }

    let mut entries = BTreeMap::new();
    for record in fields.chunks(4) {
        let [bundle, mode, lua, requires] = record else {
            return Err(io::Error::other("Incomplete bundle configuration"));
        };
        let declaration = project_path.join(format!("src/modules/{bundle}/{bundle}.module.ts"));
        if !workspace.join(&declaration).is_file() {
            return Err(io::Error::other(format!(
                "{bundle}: expected source declaration {}",
                declaration.display()
            )));
        }
        let source = normalized(&declaration.with_extension(""))?;
        let input = directory.join(format!("{bundle}.ts"));
        let manifest = directory.join(format!("{bundle}.json"));
        let entry = format!(
            "// Generated by kumi-pack. Edit the source module.\nimport {{ activate }} from {};\n\nactivate();\n",
            json(&format!("../../{source}"))
        );
        let dependencies = requires
            .split(',')
            .filter(|name| !name.is_empty())
            .map(json)
            .collect::<Vec<_>>()
            .join(", ");
        let plan = format!(
            "{{\n  \"module\": {},\n  \"mode\": {},\n  \"declaration\": {},\n  \"entry\": {},\n  \"lua\": {},\n  \"dependencies\": [{}]\n}}\n",
            json(bundle),
            json(mode),
            json(&normalized(&declaration)?),
            json(&normalized(input.strip_prefix(workspace).map_err(io::Error::other)?)?),
            json(&format!("lua/{lua}")),
            dependencies
        );
        write_generated(&input, &entry, check)?;
        write_generated(&manifest, &plan, check)?;
        println!("{bundle} ({mode}) -> lua/{lua}");
        entries.insert((*bundle).to_owned(), input);
    }
    Ok(entries)
}
