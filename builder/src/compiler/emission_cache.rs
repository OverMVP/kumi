//! Cache the validated, unstamped packet per addon entry. The linker still
//! checks ownership and computes a fresh common stamp for the entire package.
use super::{fs, Path, PathBuf};
use std::hash::{DefaultHasher, Hash, Hasher};

fn digest(value: impl Hash) -> u64 {
    let mut hash = DefaultHasher::new();
    value.hash(&mut hash);
    hash.finish()
}

pub(super) struct Cache {
    dir: PathBuf,
    version: u64,
    release: bool,
}

impl Cache {
    pub(super) fn open(workspace: &Path, link: &str) -> Option<Self> {
        if std::env::var("KUMI_BUILD_CACHE").as_deref() != Ok("1")
            || std::env::var_os("KUMI_JSX_REPORT").is_some()
        {
            return None;
        }
        let binary = fs::read(std::env::current_exe().ok()?).ok()?;
        let mode = std::env::var_os("KUMI_ADDON_MODE");
        let dir = workspace.join("build/kumi/emission");
        fs::create_dir_all(&dir).ok()?;
        Some(Self {
            dir,
            release: mode.as_deref() == Some("release".as_ref()),
            version: digest((binary, link, mode)),
        })
    }

    pub(super) fn entry(&self, source: &Path, ir: &str) -> Entry {
        let path = self
            .dir
            .join(format!("{:016x}.packet", digest((source, self.release))));
        Entry {
            path,
            input: digest((self.version, ir)),
        }
    }
}

pub(super) struct Entry {
    path: PathBuf,
    input: u64,
}

impl Entry {
    pub(super) fn read(&self) -> Option<Vec<u8>> {
        let mut bytes = fs::read(&self.path).ok()?;
        let offset = bytes.len().checked_sub(16)?;
        let (body, keys) = bytes.split_at(offset);
        if keys[..8] != self.input.to_le_bytes()
            || keys[8..] != digest(body).to_le_bytes()
            || !body.starts_with(b"kumi-addon-fragments-1\n")
        {
            return None;
        }
        bytes.truncate(offset);
        Some(bytes)
    }

    pub(super) fn store(&self, packet: &[u8]) -> std::io::Result<()> {
        use std::io::Write;
        let temp = self
            .path
            .with_extension(format!("{}.tmp", std::process::id()));
        let publish = || {
            let mut file = fs::File::create(&temp)?;
            file.write_all(packet)?;
            file.write_all(&self.input.to_le_bytes())?;
            file.write_all(&digest(packet).to_le_bytes())?;
            drop(file);
            fs::rename(&temp, &self.path)
        };
        let result = publish();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_changed_dependency_and_damaged_packet() {
        let cache = Cache {
            dir: std::env::temp_dir(),
            version: 1,
            release: true,
        };
        let source = PathBuf::from(format!("plugin-{}.ts", std::process::id()));
        let entry = cache.entry(&source, "host + plugin");
        let packet = b"kumi-addon-fragments-1\nvalidated";
        entry.store(packet).unwrap();
        assert_eq!(entry.read().unwrap(), packet);
        assert!(cache
            .entry(&source, "changed host + plugin")
            .read()
            .is_none());
        let mut data = fs::read(&entry.path).unwrap();
        data[24] ^= 1;
        fs::write(&entry.path, data).unwrap();
        assert!(entry.read().is_none());
        fs::remove_file(entry.path).unwrap();
    }
}
