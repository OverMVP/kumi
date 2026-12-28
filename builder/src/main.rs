use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::{absolute, Path, PathBuf};
use std::process::{Command, ExitCode, Output, Stdio};
use std::thread;

mod assets;
mod blp;
mod compiler;
mod config;
mod entries;
mod lua_data;
mod lua_upvalues;
mod native_ir;
mod native_signal;
mod routes;
mod wow_client;
mod wow_types;

fn modules(directory: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(directory)? {
        let path = entry?.path();
        if let Some(file) = path.file_name().and_then(|name| name.to_str()) {
            if let Some(name) = file.strip_suffix(".module.json") {
                names.push(name.to_owned());
            }
        }
    }
    names.sort();
    Ok(names)
}

fn wait_for_node_output(
    worker: io::Result<thread::ScopedJoinHandle<'_, io::Result<Output>>>,
) -> io::Result<Output> {
    worker?
        .join()
        .unwrap_or_else(|_| Err(io::Error::other("Node build worker panicked")))
}

fn build() -> Result<bool, Box<dyn std::error::Error>> {
    let root = env::current_dir()?;
    let mut workspace = root.clone();
    let mut selected = Vec::new();
    let mut check = false;
    let mut dev = false;
    let mut api_only = false;
    let mut diff = false;
    let mut lua_only = false;
    let mut jobs = 1;
    let mut routes_only = false;
    let mut legacy_routes_requested = false;
    let mut compile_source = None;
    let mut compile_config = None;
    let mut compile_sdk = None;
    let mut compile_addon = false;
    let mut compile_test = false;
    let mut compile_link = None;
    let mut compile_assets = None;
    let mut compile_output = None;
    let mut compile_fragments = false;
    let mut additional_entries = Vec::new();
    let mut compile_plugin = None;
    let mut native_emission = false;
    let mut native_ir = None;
    let mut native_out = None;
    let mut native_kernels = "none";
    let mut image_source = None;
    let mut image_output = None;
    let mut image_input_tga = false;
    let mut forever_texture = false;
    let mut packager = None;
    let mut addons_dir = None;
    let mut source = wow_client::Source {
        docs: wow_client::path_option("KUMI_WOW_DOCS"),
        install: wow_client::path_option("KUMI_WOW_INSTALL"),
        product: env::var("KUMI_WOW_PRODUCT").unwrap_or_else(|_| "wow".to_owned()),
        extractor: wow_client::path_option("KUMI_WOW_EXTRACTOR"),
        listfile: wow_client::path_option("KUMI_WOW_LISTFILE"),
    };
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        let value = || format!("Expected a value after {arg}");
        match arg.as_str() {
            "build" => {}
            "wow-api" => api_only = true,
            "routes" => routes_only = true,
            "compile" => compile_source = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--tsconfig" => compile_config = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--sdk-root" => compile_sdk = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--addon-entry" => compile_addon = true,
            "--test-entry" => {
                compile_addon = true;
                compile_test = true;
            }
            "--addon-link" => compile_link = Some(args.next().ok_or_else(value)?),
            "--addon-fragments" => compile_fragments = true,
            "--addon-chunk" => {
                let source = args.next().ok_or_else(value)?;
                let target = args.next().ok_or_else(value)?;
                additional_entries.push((source, target));
            }
            "--compile-output" => {
                compile_output = Some(PathBuf::from(args.next().ok_or_else(value)?))
            }
            "--addon-plugin" => {
                compile_plugin = Some(match args.next().as_deref() {
                    Some("external") => compiler::AddonPlugin::External,
                    Some("embeddable") => compiler::AddonPlugin::Embeddable,
                    _ => return Err("Expected --addon-plugin external or embeddable".into()),
                });
            }
            "--addon-assets-dir" => {
                compile_assets = Some(PathBuf::from(args.next().ok_or_else(value)?))
            }
            "emit-native" => native_emission = true,
            "--ir" => native_ir = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--out" => native_out = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--native-kernels" => {
                native_kernels = match args.next().as_deref() {
                    Some("none") => "none",
                    Some("signal") => "signal",
                    _ => return Err("Expected --native-kernels none or signal".into()),
                };
            }
            "image" => image_source = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--image-output" => image_output = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--image-input-tga" => image_input_tga = true,
            "--forever-texture" => forever_texture = true,
            "--routes-dir" => {
                let supplied = args.next().ok_or_else(value)?;
                if Path::new(&supplied) != Path::new(routes::SOURCE_DIRECTORY) {
                    return Err(
                        format!("File routes belong in {}", routes::SOURCE_DIRECTORY).into(),
                    );
                }
                // Existing hosts can still request route generation using the canonical path.
                legacy_routes_requested = true;
            }
            "--check" => check = true,
            "--diff" => diff = true,
            "--dev" => dev = true,
            "--lua-only" => lua_only = true,
            "--jobs" => {
                jobs = match args.next().as_deref() {
                    Some("1") => 1,
                    Some("2") => 2,
                    Some(value) => {
                        return Err(
                            format!("Invalid --jobs value {value:?}. Expected 1 or 2.").into()
                        )
                    }
                    None => return Err("Expected 1 or 2 after --jobs".into()),
                };
            }
            "--workspace" => workspace = absolute(args.next().ok_or_else(value)?)?,
            "--packager" => packager = Some(absolute(args.next().ok_or_else(value)?)?),
            "--addons-dir" => addons_dir = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--docs" => source.docs = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--wow" => source.install = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--product" => source.product = args.next().ok_or_else(value)?,
            "--extractor" => source.extractor = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            "--listfile" => source.listfile = Some(PathBuf::from(args.next().ok_or_else(value)?)),
            _ if !arg.starts_with('-') => {
                if !selected.contains(&arg) {
                    selected.push(arg);
                }
            }
            _ => return Err(format!("Unknown option {arg}").into()),
        }
    }
    let output = workspace.join(if dev { ".kumi" } else { "build" });
    if native_emission {
        let input = native_ir.ok_or("emit-native requires --ir")?;
        let target = native_out.ok_or("emit-native requires --out")?;
        compiler::emit_native(&workspace.join(input), &workspace.join(target))?;
        return Ok(true);
    }
    if native_ir.is_some() || native_out.is_some() {
        return Err("--ir and --out require emit-native".into());
    }
    if native_kernels == "signal" && !lua_only {
        return Err("--native-kernels signal requires --lua-only".into());
    }
    if let Some(input) = image_source {
        let output = image_output.ok_or("Expected --image-output for image")?;
        let source = if input == Path::new("-") {
            input
        } else {
            workspace.join(input)
        };
        assets::build(
            &source,
            &workspace.join(output),
            check,
            image_input_tga,
            forever_texture,
        )?;
        return Ok(true);
    }
    if image_output.is_some() {
        return Err("--image-output requires the image command".into());
    }
    if forever_texture {
        return Err("--forever-texture requires the image command".into());
    }
    if image_input_tga {
        return Err("--image-input-tga requires the image command".into());
    }
    if !additional_entries.is_empty()
        && (!compile_fragments || compile_plugin.is_some() || compile_test)
    {
        return Err("--addon-chunk requires a linked addon fragment build".into());
    }
    if let Some(input) = compile_source {
        if compile_link
            .as_ref()
            .is_some_and(|stamp| !compile_addon || stamp.trim().is_empty())
        {
            return Err("--addon-link requires --addon-entry and a build stamp".into());
        }
        if compile_assets.is_some() && !compile_addon {
            return Err("--addon-assets-dir requires --addon-entry".into());
        }
        if compile_plugin.is_some() && !compile_addon {
            return Err("--addon-plugin requires --addon-entry".into());
        }
        if compile_fragments && (compile_link.is_none() || compile_output.is_none()) {
            return Err("--addon-fragments requires --addon-link and --compile-output".into());
        }
        let input = absolute(workspace.join(input))?;
        let stem = input
            .file_stem()
            .and_then(|stem| stem.to_str())
            .ok_or("Invalid TypeScript filename")?;
        let sdk = compile_sdk.map_or_else(|| workspace.clone(), |path| workspace.join(path));
        let config = compile_config.map(|path| workspace.join(path));
        let assets = compile_assets.map(|path| workspace.join(path));
        let output = compile_output.map_or_else(
            || output.join("compiler").join(format!("{stem}.lua")),
            |path| workspace.join(path),
        );
        compiler::compile(
            &root,
            compiler::ProjectCompile {
                workspace: &workspace,
                sdk: &sdk,
                config: config.as_deref(),
                source: &input,
                output: &output,
                check,
                addon: compile_addon,
                test: compile_test,
                link: compile_link.as_deref(),
                assets: assets.as_deref(),
                plugin: compile_plugin,
                fragments: compile_fragments,
                chunks: additional_entries
                    .into_iter()
                    .map(|(entry, target)| {
                        Ok((absolute(workspace.join(entry))?, workspace.join(target)))
                    })
                    .collect::<Result<Vec<_>, Box<dyn std::error::Error>>>()?,
            },
        )?;
        return Ok(true);
    }
    if compile_config.is_some()
        || compile_sdk.is_some()
        || compile_addon
        || compile_link.is_some()
        || compile_assets.is_some()
        || compile_output.is_some()
        || compile_plugin.is_some()
        || compile_fragments
    {
        return Err("Native compiler options require compile".into());
    }
    if routes_only || legacy_routes_requested {
        routes::generate(&workspace, &output, check)?;
        if routes_only {
            return Ok(true);
        }
    }
    let package = !check && !dev && !lua_only && !api_only && selected.is_empty();
    let install = if package {
        match addons_dir {
            Some(path) => Some(path),
            None => config::addons_dir(&root)?,
        }
    } else if addons_dir.is_some() {
        return Err("--addons-dir requires a complete addon build".into());
    } else {
        None
    };
    source.generate(&workspace, &output.join("types/wow-api.d.ts"), check, diff)?;
    if api_only {
        return Ok(true);
    }
    let available = modules(&root.join("modules"))?;
    for module in &selected {
        if !available.contains(module) {
            return Err(
                format!("Unknown module {module}. Modules: {}", available.join(", ")).into(),
            );
        }
    }
    if selected.is_empty() {
        selected = available;
    }
    if selected.is_empty() {
        return Err("No module configurations found".into());
    }

    let entries = entries::generate(&workspace, &root, &output, &selected, check)?;
    let executable = env::current_exe()?;
    let mut succeeded = true;
    for batch in selected.chunks(jobs) {
        let outputs = thread::scope(|scope| {
            let children: Vec<_> = batch
                .iter()
                .map(|module| {
                    let mut command = Command::new("node");
                    command
                        .current_dir(&root)
                        .args(["--v8-pool-size=1", "scripts/build.mjs", module])
                        .env("KUMI_OUTPUT", &output)
                        .env("KUMI_PACK_BIN", &executable)
                        .env("KUMI_NATIVE_KERNELS", native_kernels)
                        .env("UV_THREADPOOL_SIZE", "1")
                        .stdin(Stdio::inherit());
                    if let Some(entry) = entries.get(module) {
                        command.env("KUMI_BUNDLE_ENTRY", entry);
                    }
                    if check {
                        command.arg("--check");
                    }
                    thread::Builder::new().spawn_scoped(scope, move || command.output())
                })
                .collect();
            children
                .into_iter()
                .map(wait_for_node_output)
                .collect::<Vec<_>>()
        });
        for (module, result) in batch.iter().zip(outputs) {
            match result {
                Ok(output) => {
                    io::stdout().write_all(&output.stdout)?;
                    io::stderr().write_all(&output.stderr)?;
                    succeeded &= output.status.success();
                }
                Err(error) => {
                    eprintln!("{module}: {error}");
                    succeeded = false;
                }
            }
        }
    }
    if succeeded && package {
        if let Some(packager) = packager {
            let mut command = Command::new("node");
            command
                .current_dir(&root)
                .arg("--v8-pool-size=1")
                .arg(packager)
                .env("UV_THREADPOOL_SIZE", "1")
                .env("KUMI_OUTPUT", &output);
            if let Some(target) = install {
                command.env("KUMI_ADDONS_DIR", workspace.join(target));
            }
            succeeded = command.status()?.success();
        }
    }
    Ok(succeeded)
}

fn main() -> ExitCode {
    match build() {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn node_worker_failures_are_reported_as_io_errors() {
        let denied = io::Error::from(io::ErrorKind::PermissionDenied);
        assert_eq!(
            wait_for_node_output(Err(denied)).unwrap_err().kind(),
            io::ErrorKind::PermissionDenied
        );

        thread::scope(|scope| {
            let worker = thread::Builder::new().spawn_scoped(scope, || panic!("worker failed"));
            assert_eq!(
                wait_for_node_output(worker).unwrap_err().to_string(),
                "Node build worker panicked"
            );
        });
    }
}
