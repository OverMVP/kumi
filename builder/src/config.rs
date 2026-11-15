use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

pub fn addons_dir(project: &Path) -> io::Result<Option<PathBuf>> {
    let path = project.join("kumi.config.ts");
    if !path.try_exists()? {
        return Ok(None);
    }
    let output = Command::new("node")
        .current_dir(project)
        .args(["--input-type=module", "-e"])
        .arg(
            r#"
            import { pathToFileURL } from "node:url";
            const { default: config } = await import(pathToFileURL(process.argv[1]).href);
            const directory = config?.build?.addonsDir;
            if (directory !== undefined) {
                if (typeof directory !== "string" || !directory.trim() || directory.includes("\0")) {
                    throw new Error("build.addonsDir must be a non-empty path");
                }
            }
            process.stdout.write("\0" + (directory ?? ""));
            "#,
        )
        .arg(path)
        .output()?;
    if !output.status.success() {
        return Err(io::Error::other(format!(
            "Could not load kumi.config.ts: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    let output = String::from_utf8(output.stdout).map_err(io::Error::other)?;
    let (_, directory) = output.rsplit_once('\0').ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidData,
            "Config loader returned no result",
        )
    })?;
    Ok((!directory.is_empty()).then(|| PathBuf::from(directory)))
}
