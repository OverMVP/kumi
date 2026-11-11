use crate::wow_types::{self, DIRECTORY};
use std::env;
use std::fs;
use std::io;
use std::path::{absolute, Path, PathBuf};
use std::process::Command;

const API_PATH: &str = "interface/addons/blizzard_apidocumentationgenerated/";
const LIST_URL: &str =
    "https://github.com/wowdev/wow-listfile/releases/latest/download/community-listfile.csv";

pub struct Source {
    pub docs: Option<PathBuf>,
    pub install: Option<PathBuf>,
    pub product: String,
    pub extractor: Option<PathBuf>,
    pub listfile: Option<PathBuf>,
}

fn local_build(
    install: &Path,
    product: &str,
) -> Result<(String, String), Box<dyn std::error::Error>> {
    let info = fs::read_to_string(install.join(".build.info"))?;
    let mut rows = info.lines();
    let headers: Vec<_> = rows
        .next()
        .ok_or("Empty .build.info")?
        .split('|')
        .map(|value| {
            value
                .trim_start_matches('\u{feff}')
                .split('!')
                .next()
                .unwrap()
        })
        .collect();
    let column = |name| {
        headers
            .iter()
            .position(|header| *header == name)
            .ok_or_else(|| format!("Missing .build.info column {name}"))
    };
    let (active, kind, version, key) = (
        column("Active")?,
        column("Product")?,
        column("Version")?,
        column("Build Key")?,
    );
    for row in rows {
        let fields: Vec<_> = row.split('|').collect();
        if fields.get(active) != Some(&"1") || fields.get(kind) != Some(&product) {
            continue;
        }
        let version = *fields.get(version).ok_or("Missing installed WoW version")?;
        let key = *fields.get(key).ok_or("Missing installed WoW build key")?;
        if version.is_empty()
            || !version.bytes().all(|b| b.is_ascii_digit() || b == b'.')
            || key.len() != 32
            || !key.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("Invalid WoW version or build key in .build.info".into());
        }
        return Ok((version.to_owned(), key.to_owned()));
    }
    Err(format!("No active {product} installation in {}", install.display()).into())
}

fn docs_path(path: &Path) -> PathBuf {
    for candidate in [
        path.to_owned(),
        path.join("Interface/AddOns/Blizzard_APIDocumentationGenerated"),
        path.join("BlizzardInterfaceCode/Interface/AddOns/Blizzard_APIDocumentationGenerated"),
    ] {
        if candidate.read_dir().is_ok_and(|files| {
            files.flatten().any(|entry| {
                entry
                    .file_name()
                    .eq_ignore_ascii_case("blizzard_apidocumentationgenerated.toc")
            })
        }) {
            return candidate;
        }
    }
    path.to_owned()
}

fn api_list(source: &Path, target: &Path) -> io::Result<()> {
    let list = fs::read_to_string(source)?;
    let mut selected = String::new();
    for line in list.lines() {
        let Some((id, name)) = line.trim_start_matches('\u{feff}').split_once(';') else {
            continue;
        };
        let name = name.replace('\\', "/").to_ascii_lowercase();
        let Some(file) = name.strip_prefix(API_PATH) else {
            continue;
        };
        if id.parse::<u32>().is_ok()
            && file
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.')
            && (file.ends_with(".lua") || file.ends_with(".toc"))
        {
            selected.push_str(id);
            selected.push(';');
            selected.push_str(&name);
            selected.push('\n');
        }
    }
    if selected.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Listfile has no Blizzard API documentation",
        ));
    }
    fs::write(target, selected)
}

impl Source {
    pub fn generate(
        &self,
        workspace: &Path,
        output: &Path,
        check: bool,
        diff: bool,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let (systems, origin) = if let Some(docs) = &self.docs {
            (
                wow_types::load(&docs_path(docs))?,
                "supplied Blizzard export".to_owned(),
            )
        } else {
            if self.product.is_empty()
                || !self
                    .product
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                return Err("Invalid WoW product name".into());
            }
            let start = self.install.as_deref().unwrap_or(workspace);
            let install = start
                .ancestors()
                .find(|path| path.join(".build.info").is_file())
                .ok_or("WoW installation not found. Pass --wow <install> or --docs <export>.")?;
            let install = absolute(install)?;
            let (version, key) = local_build(&install, &self.product)?;
            let cache = workspace
                .join(".kumi/wow")
                .join(format!("{}-{version}-{key}", self.product));
            let docs = cache.join("interface/addons").join(DIRECTORY);
            let systems = match wow_types::load(&docs) {
                Ok(systems) => systems,
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    self.extract(workspace, &install, &cache)?;
                    wow_types::load(&docs)?
                }
                Err(error) => return Err(error.into()),
            };
            (systems, format!("WoW {} {version} ({key})", self.product))
        };
        let (typescript, functions, events) = wow_types::generate(&systems, &origin);
        let previous = fs::read_to_string(output).ok();
        if diff {
            if let Some(previous) = &previous {
                wow_types::report_changes(previous, &typescript);
            } else {
                println!("No previous WoW declarations at {}", output.display());
            }
        }
        if previous.as_deref() != Some(&typescript) {
            if check {
                return Err("WoW declarations are stale. Run kumi-pack build.".into());
            }
            fs::create_dir_all(output.parent().unwrap())?;
            fs::write(output, typescript)?;
        }
        println!(
            "WoW API: {origin}, {} documentation files, {functions} functions, {events} events",
            systems.len()
        );
        Ok(())
    }

    fn extract(
        &self,
        workspace: &Path,
        install: &Path,
        cache: &Path,
    ) -> Result<(), Box<dyn std::error::Error>> {
        fs::create_dir_all(cache)?;
        let candidate = workspace.join(".kumi/tools/CASCConsole.exe");
        let tool = self.extractor.clone().unwrap_or_else(|| {
            if candidate.is_file() {
                candidate
            } else {
                PathBuf::from("CASCConsole")
            }
        });
        let tool = if tool.is_file() {
            absolute(tool)?
        } else {
            tool
        };
        let list = cache.join("api-listfile.csv");
        if let Some(path) = &self.listfile {
            api_list(path, &list)?;
        } else {
            let full = cache.join("community-listfile.csv");
            let status = Command::new("curl")
                .args([
                    "--fail",
                    "--location",
                    "--silent",
                    "--show-error",
                    LIST_URL,
                    "-o",
                ])
                .arg(&full)
                .status()?;
            if !status.success() {
                return Err("Unable to download the WoW file list. Pass --listfile <csv>.".into());
            }
            api_list(&full, &list)?;
            fs::remove_file(full)?;
        }
        let result = Command::new(&tool)
            .args(["-m", "Listfile", "-e"]).arg(&list)
            .arg("-d").arg(cache)
            .args(["-l", "All_WoW", "-p", &self.product, "-s"]).arg(install)
            .current_dir(cache).output().map_err(|error| format!(
                "Could not run {}: {error}. Install CASCConsole, pass --extractor, or use --docs.", tool.display()))?;
        let mut log = result.stdout;
        log.extend(result.stderr);
        let log_path = cache.join("extract.log");
        fs::write(&log_path, log)?;
        if !result.status.success() || !cache.join("interface/addons").join(DIRECTORY).is_dir() {
            return Err(format!(
                "Unable to extract the client API. See {}",
                log_path.display()
            )
            .into());
        }
        Ok(())
    }
}

pub fn path_option(var: &str) -> Option<PathBuf> {
    env::var_os(var)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}
