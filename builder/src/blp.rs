//! BLP2 with a single BC1 (opaque) or BC3 (alpha) level. Mipmaps would bleed
//! adjacent flipbook frames into one another.
use image::RgbaImage;

const HEADER: usize = 1172;

pub fn encode(image: &RgbaImage) -> Vec<u8> {
    let (width, height) = image.dimensions();
    let alpha = image.pixels().any(|p| p[3] != 255);
    let bytes = if alpha { 16 } else { 8 };
    let length = width.div_ceil(4) * height.div_ceil(4) * bytes;
    let mut out = vec![0; HEADER + length as usize];
    out[..4].copy_from_slice(b"BLP2");
    out[4] = 1;
    out[8] = 2;
    if alpha {
        out[9] = 8;
        out[10] = 7;
    }
    out[12..16].copy_from_slice(&width.to_le_bytes());
    out[16..20].copy_from_slice(&height.to_le_bytes());
    out[20..24].copy_from_slice(&(HEADER as u32).to_le_bytes());
    out[84..88].copy_from_slice(&length.to_le_bytes());

    let mut offset = HEADER;
    for y in (0..height).step_by(4) {
        for x in (0..width).step_by(4) {
            let mut pixels = [[0; 4]; 16];
            let mut lo = 255;
            let mut hi = 0;
            for (i, p) in pixels.iter_mut().enumerate() {
                *p = image
                    .get_pixel(
                        (x + i as u32 % 4).min(width - 1),
                        (y + i as u32 / 4).min(height - 1),
                    )
                    .0;
                lo = lo.min(p[3]);
                hi = hi.max(p[3]);
            }
            // Canonical empty blocks compress well in the distribution ZIP.
            if hi != 0 {
                if alpha {
                    let bits = alpha_block(&pixels, lo, hi);
                    out[offset..offset + 8].copy_from_slice(&bits.to_le_bytes());
                }
                let end = offset + bytes as usize;
                out[end - 8..end].copy_from_slice(&color_block(&pixels).to_le_bytes());
            }
            offset += bytes as usize;
        }
    }
    out
}

fn alpha_block(pixels: &[[u8; 4]; 16], low: u8, high: u8) -> u64 {
    let mut bits = u64::from(high) | (u64::from(low) << 8);
    let span = u32::from(high - low);
    if let Some(divisor) = std::num::NonZeroU32::new(span) {
        for (i, p) in pixels.iter().enumerate() {
            let step = (u32::from(p[3] - low) * 7 + span / 2) / divisor;
            bits |= [1u64, 7, 6, 5, 4, 3, 2, 0][step as usize] << (16 + i * 3);
        }
    }
    bits
}

fn rgb565([r, g, b, _]: [u8; 4]) -> u16 {
    let quantize = |v, max| (u16::from(v) * max + 127) / 255;
    (quantize(r, 31) << 11) | (quantize(g, 63) << 5) | quantize(b, 31)
}

fn rgb(c: u16) -> [i32; 3] {
    let c = i32::from(c);
    [
        (c >> 11) * 255 / 31,
        ((c >> 5) & 63) * 255 / 63,
        (c & 31) * 255 / 31,
    ]
}

fn color_block(pixels: &[[u8; 4]; 16]) -> u64 {
    // Select actual endpoints along the channel with the largest range.
    // Ignore invisible RGB so it cannot wash out a thin trail.
    let mut min = [[255; 4]; 3];
    let mut max = [[0; 4]; 3];
    for &p in pixels {
        if p[3] == 0 {
            continue;
        }
        for c in 0..3 {
            if p[c] <= min[c][c] {
                min[c] = p;
            }
            if p[c] >= max[c][c] {
                max[c] = p;
            }
        }
    }
    let c = (0..3).max_by_key(|&i| max[i][i] - min[i][i]).unwrap();
    let (a, b) = (rgb565(max[c]), rgb565(min[c]));
    let (first, last) = (a.max(b), a.min(b));
    let mut bits = u64::from(first) | (u64::from(last) << 16);
    if first == last {
        return bits;
    }
    let start = rgb(first);
    let end = rgb(last);
    let delta = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
    let norm = delta[0] * delta[0] + delta[1] * delta[1] + delta[2] * delta[2];
    for (i, p) in pixels.iter().enumerate() {
        if p[3] == 0 {
            continue;
        }
        let dot = (i32::from(p[0]) - start[0]) * delta[0]
            + (i32::from(p[1]) - start[1]) * delta[1]
            + (i32::from(p[2]) - start[2]) * delta[2];
        let step = (3 * dot.clamp(0, norm) + norm / 2) / norm;
        bits |= [0u64, 2, 3, 1][step as usize] << (32 + 2 * i);
    }
    bits
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn opaque_bc1_blocks_are_top_down() {
        let image = RgbaImage::from_fn(4, 8, |_, y| {
            if y < 4 {
                Rgba([255, 0, 0, 255])
            } else {
                Rgba([0, 0, 255, 255])
            }
        });
        let data = encode(&image);
        assert_eq!(&data[0..12], b"BLP2\x01\0\0\0\x02\0\0\0");
        assert_eq!(&data[20..24], &(HEADER as u32).to_le_bytes());
        assert_eq!(&data[84..88], &16u32.to_le_bytes());
        assert_eq!(
            &data[HEADER..],
            &[0, 248, 0, 248, 0, 0, 0, 0, 31, 0, 31, 0, 0, 0, 0, 0]
        );
    }

    #[test]
    fn bc3_preserves_alpha_endpoints_and_blank_tiles() {
        let mut image = RgbaImage::new(8, 4);
        image.put_pixel(0, 0, Rgba([255, 255, 255, 255]));
        image.put_pixel(1, 0, Rgba([255, 255, 255, 219]));
        let data = encode(&image);
        assert_eq!(&data[8..12], &[2, 8, 7, 0]);
        assert_eq!(&data[HEADER..HEADER + 3], &[255, 0, 0b01010000]);
        assert_eq!(&data[HEADER + 16..], &[0; 16]);
    }
}
