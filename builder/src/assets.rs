use image::codecs::png::PngEncoder;
use image::{
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, ImageReader,
    RgbaImage,
};
use std::fs;
use std::io::{self, Cursor, Read};
use std::path::Path;

pub(crate) const MAX_TEXTURE_SIZE: u32 = 4096;

/// An uncompressed 32-bit TGA with its origin at the bottom left (descriptor 0x08), the layout of every TGA the
/// client is known to read (2026-11-22): the `image` crate writes a top-left origin, which not every reader honors.
fn encode_tga(image: &RgbaImage) -> Vec<u8> {
    let (width, height) = image.dimensions();
    let mut bytes = Vec::with_capacity(18 + (width * height * 4) as usize);
    bytes.extend_from_slice(&[0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    bytes.extend_from_slice(&(width as u16).to_le_bytes());
    bytes.extend_from_slice(&(height as u16).to_le_bytes());
    bytes.extend_from_slice(&[32, 0x08]);
    for y in (0..height).rev() {
        for x in 0..width {
            let [r, g, b, a] = image.get_pixel(x, y).0;
            bytes.extend_from_slice(&[b, g, r, a]);
        }
    }
    bytes
}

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

fn is_direct_tga(data: &[u8], width: u32, height: u32) -> bool {
    data.get(1..3) == Some(&[0, 2])
        && matches!(data.get(16), Some(24 | 32))
        && width.is_power_of_two()
        && height.is_power_of_two()
}

pub fn direct_tga_dimensions(input: &Path) -> Result<(u32, u32), Box<dyn std::error::Error>> {
    let data = fs::read(input)?;
    let decoder = ImageReader::with_format(Cursor::new(&data), ImageFormat::Tga).into_decoder()?;
    let (width, height) = decoder.dimensions();
    if width > MAX_TEXTURE_SIZE || height > MAX_TEXTURE_SIZE || !is_direct_tga(&data, width, height)
    {
        return Err(format!(
            "{}: expected a direct power-of-two WoW TGA",
            input.display()
        )
        .into());
    }
    DynamicImage::from_decoder(decoder)?;
    Ok((width, height))
}

// Count source RGB only. Transparent power-of-two padding must not turn a
// 256-color sprite sheet into a lossy texture. Alpha is preserved separately.
fn fits_palette(image: &RgbaImage) -> bool {
    let mut colors = std::collections::HashSet::with_capacity(257);
    let mut previous = None;
    for pixel in image.pixels() {
        let [r, g, b, _] = pixel.0;
        let rgb = [r, g, b];
        if previous != Some(rgb) {
            colors.insert(rgb);
            if colors.len() > 256 {
                return false;
            }
            previous = Some(rgb);
        }
    }
    true
}

pub fn build(
    input: &Path,
    output: &Path,
    check: bool,
    tga_input: bool,
    forever_texture: bool,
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
    let blp_output = output
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("blp"));
    if is_tga && !png_output && !blp_output && is_direct_tga(&data, width, height) {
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
    // Forever can display indexed BLP2 alpha sheets as solid green rectangles.
    let use_tga = blp_output && forever_texture && fits_palette(&image);
    let (texture_width, texture_height) = (width.next_power_of_two(), height.next_power_of_two());
    let texture = if (width, height) == (texture_width, texture_height) {
        image
    } else {
        let mut padded = RgbaImage::new(texture_width, texture_height);
        image::imageops::replace(&mut padded, &image, 0, 0);
        padded
    };
    let dimensions = format!("{width} {height} {texture_width} {texture_height}");
    if use_tga {
        publish(&output.with_extension("tga"), &encode_tga(&texture), check)?;
        println!("{dimensions} tga");
        return Ok(());
    }
    let encoded = if !blp_output {
        encode_tga(&texture)
    } else if forever_texture {
        crate::blp::blocks(&texture, texture.pixels().any(|pixel| pixel[3] != 255))
    } else {
        crate::blp::encode(&texture)
    };
    publish(output, &encoded, check)?;
    println!("{dimensions}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forever_counts_rgb_without_alpha_or_padding() {
        let mut sheet =
            RgbaImage::from_fn(256, 3, |x, y| image::Rgba([x as u8, 29, 98, (x + y) as u8]));
        assert!(fits_palette(&sheet));
        sheet.put_pixel(0, 0, image::Rgba([0, 31, 98, 255]));
        assert!(!fits_palette(&sheet));
    }

    #[test]
    fn tga_rows_run_bottom_up_in_bgra() {
        let mut image = RgbaImage::new(2, 2);
        image.put_pixel(0, 0, image::Rgba([1, 2, 3, 4]));
        image.put_pixel(1, 1, image::Rgba([5, 6, 7, 8]));
        let tga = encode_tga(&image);
        assert_eq!(
            &tga[..18],
            &[0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 32, 8]
        );
        // The bottom row comes first: (0, 1) then (1, 1); then the top row (0, 0), (1, 0).
        assert_eq!(
            &tga[18..],
            &[0, 0, 0, 0, 7, 6, 5, 8, 3, 2, 1, 4, 0, 0, 0, 0]
        );
        let decoded = image::load_from_memory_with_format(&tga, ImageFormat::Tga)
            .unwrap()
            .into_rgba8();
        assert_eq!(decoded, image);
    }
}
