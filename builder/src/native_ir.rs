use std::io::Read;
use std::path::Path;

type Compile<T> = Result<T, Box<dyn std::error::Error>>;
const LIMIT: u64 = 4096;
const FINGERPRINT: &str = include_str!("signal-kernel.fingerprint");

pub struct SignalFactory {
    pub source_hash: String,
}

fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn signal_from_hashes(source: &str, fingerprint: &str) -> Compile<SignalFactory> {
    if !hash(source) || fingerprint != FINGERPRINT.trim() {
        return Err("Unsupported native Signal source hash or fingerprint".into());
    }
    Ok(SignalFactory {
        source_hash: source.to_owned(),
    })
}

pub fn read_signal(path: &Path) -> Compile<SignalFactory> {
    let mut input = String::new();
    std::fs::File::open(path)?
        .take(LIMIT + 1)
        .read_to_string(&mut input)?;
    if input.len() as u64 > LIMIT {
        return Err("Native IR exceeds the size limit".into());
    }
    let records: Vec<_> = input.lines().collect();
    let ["kumi-native-1", "target\t5.1", "module\tsrc/signal-kernel", "intrinsic\tSignalFactoryV1", source, fingerprint, span, "export\tcreateSignalFactory\tno-self\t3\tscalar", "imports\t0", "end"] =
        records.as_slice()
    else {
        return Err("Unsupported native IR schema, target, module, or ABI".into());
    };
    let source_hash = source
        .strip_prefix("source\t")
        .ok_or("Missing source hash")?;
    let fingerprint = fingerprint
        .strip_prefix("fingerprint\t")
        .ok_or("Missing fingerprint")?;
    let coordinates: Vec<_> = span
        .strip_prefix("span\t")
        .ok_or("Missing source span")?
        .split('\t')
        .collect();
    if coordinates.len() != 4
        || coordinates.iter().any(|value| {
            value
                .parse::<u32>()
                .ok()
                .filter(|value| *value > 0)
                .is_none()
        })
    {
        return Err("Invalid native IR source span".into());
    }
    signal_from_hashes(source_hash, fingerprint)
}
