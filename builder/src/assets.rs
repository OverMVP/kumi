use image::codecs::png::PngEncoder;
use image::codecs::tga::TgaEncoder;
use image::{
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, ImageReader,
    RgbaImage,
};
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

pub fn build(
    input: &Path,
    output: &Path,
    check: bool,
    tga_input: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut data = Vec::new();
    if input == Path::new("-") {
        io::stdin().lock().read_to_end(&mut data)?;
    } else {
        data = fs::read(input)?;
    }
    let is_tga = tga_input
        || input
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("tga"));
    let source = Cursor::new(&data);
    let mut decoder = if is_tga {
        ImageReader::with_format(source, ImageFormat::Tga)
    } else {
        ImageReader::new(source).with_guessed_format()?
    }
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
    let png_output = output
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("png"));
    if is_tga
        && !png_output
        && data.get(1..3) == Some(&[0, 2])
        && matches!(data.get(16), Some(24 | 32))
        && width.is_power_of_two()
        && height.is_power_of_two()
    {
        publish(output, &data, check)?;
        println!("{width} {height} {width} {height}");
        return Ok(());
    }
    image.apply_orientation(orientation);
    let image = image.into_rgba8();
    let (width, height) = image.dimensions();
    if png_output {
        let mut png = Vec::new();
        PngEncoder::new(&mut png).write_image(
            image.as_raw(),
            width,
            height,
            ExtendedColorType::Rgba8,
        )?;
        publish(output, &png, check)?;
        println!("{width} {height} {width} {height}");
        return Ok(());
    }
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
