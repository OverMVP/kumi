use image::codecs::tga::TgaEncoder;
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageReader, RgbaImage};
use std::fs;
use std::io::{self, Cursor, Read};
use std::path::Path;

const MAX_TEXTURE_SIZE: u32 = 4096;

fn publish(path: &Path, bytes: &[u8], check: bool) -> io::Result<()> {
    if fs::read(path).ok().as_deref() == Some(bytes) {
        return Ok(());
    }
    if check {
        return Err(io::Error::other(format!(
            "{} is stale; run the UI build",
            path.display()
        )));
    }
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&temp, bytes)?;
    match fs::rename(&temp, path) {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&temp);
            if fs::read(path).ok().as_deref() == Some(bytes) {
                Ok(())
            } else {
                Err(error)
            }
        }
    }
}

pub fn build(input: &Path, output: &Path, check: bool) -> Result<(), Box<dyn std::error::Error>> {
    let mut data = Vec::new();
    if input == Path::new("-") {
        io::stdin().lock().read_to_end(&mut data)?;
    } else {
        data = fs::read(input)?;
    }
    let mut decoder = ImageReader::new(Cursor::new(data))
        .with_guessed_format()?
        .into_decoder()?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 || width > MAX_TEXTURE_SIZE || height > MAX_TEXTURE_SIZE {
        return Err(format!(
            "{}: image dimensions {width}x{height} exceed the 1–{MAX_TEXTURE_SIZE} texture range",
            input.display()
        )
        .into());
    }
    let orientation = decoder.orientation()?;
    let mut image = DynamicImage::from_decoder(decoder)?;
    image.apply_orientation(orientation);
    let image = image.into_rgba8();
    let (width, height) = image.dimensions();
    let (texture_width, texture_height) = (width.next_power_of_two(), height.next_power_of_two());
    let texture = if (width, height) == (texture_width, texture_height) {
        image
    } else {
        let mut padded = RgbaImage::new(texture_width, texture_height);
        image::imageops::replace(&mut padded, &image, 0, 0);
        padded
    };
    let mut tga = Vec::new();
    TgaEncoder::new(&mut tga).disable_rle().write_image(
        texture.as_raw(),
        texture_width,
        texture_height,
        ExtendedColorType::Rgba8,
    )?;
    publish(output, &tga, check)?;
    println!("{width} {height} {texture_width} {texture_height}");
    Ok(())
}
