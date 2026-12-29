use std::f64::consts::PI;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;

use image::imageops::FilterType;
use image::DynamicImage;
use sha2::{Digest, Sha256};

use crate::error::EngineResult;

pub const PHASH_CORRUPT: &str = "corrupt";
pub const PHASH_UNSUPPORTED: &str = "0000000000000000";

/// Streaming SHA-256 hex digest (lowercase 64 chars).
pub fn compute_sha256(path: &Path) -> EngineResult<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Computes a 64-bit DCT perceptual hash (16-char lowercase hex) from a decoded image.
/// Algorithm: resize to 32x32 grayscale -> 8x8 low-frequency 2D DCT -> median threshold
/// over the 64 coefficients (excluding DC at (0,0) from the median calculation).
pub fn compute_phash(img: &DynamicImage) -> String {
    let small = img.resize_exact(32, 32, FilterType::Triangle).to_luma8();
    let mut pixels = [[0.0f64; 32]; 32];
    for (y, row) in pixels.iter_mut().enumerate() {
        for (x, cell) in row.iter_mut().enumerate() {
            *cell = small.get_pixel(x as u32, y as u32)[0] as f64;
        }
    }

    // Precompute cosine table for 8x32 2D DCT once per process
    static COS_TABLE: OnceLock<[[f64; 32]; 8]> = OnceLock::new();
    let cos_table = COS_TABLE.get_or_init(|| {
        let mut t = [[0.0f64; 32]; 8];
        for (k, row) in t.iter_mut().enumerate() {
            for (n, cell) in row.iter_mut().enumerate() {
                *cell = (((2 * n + 1) as f64 * k as f64 * PI) / 64.0).cos();
            }
        }
        t
    });

    let mut coeffs = [0.0f64; 64];
    for u in 0..8 {
        for v in 0..8 {
            let mut sum = 0.0f64;
            for y in 0..32 {
                let cy = cos_table[v][y];
                for x in 0..32 {
                    sum += pixels[y][x] * cos_table[u][x] * cy;
                }
            }
            coeffs[u * 8 + v] = sum;
        }
    }

    // Median over the 63 AC coefficients (excluding DC coeff[0])
    let mut ac: Vec<f64> = coeffs[1..].to_vec();
    ac.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median = ac[ac.len() / 2];

    let mut bits: u64 = 0;
    for (i, &c) in coeffs.iter().enumerate() {
        if i > 0 && c > median {
            bits |= 1u64 << (63 - i);
        }
    }

    format!("{bits:016x}")
}

/// Returns `true` if the phash string is a valid non-placeholder 64-bit hex hash.
pub fn is_valid_phash(phash: &str) -> bool {
    phash.len() == 16
        && phash != PHASH_UNSUPPORTED
        && phash.chars().all(|c| c.is_ascii_hexdigit())
}

/// Hamming distance between two 16-char hex perceptual hashes.
pub fn hamming_distance_hex(a: &str, b: &str) -> Option<u32> {
    if !is_valid_phash(a) || !is_valid_phash(b) {
        return None;
    }
    let va = u64::from_str_radix(a, 16).ok()?;
    let vb = u64::from_str_radix(b, 16).ok()?;
    Some((va ^ vb).count_ones())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    fn make_pattern(shift: i16) -> DynamicImage {
        let buf = ImageBuffer::from_fn(64, 64, |x, y| {
            let base = ((x * 3 + y * 5) % 240) as i16 + shift;
            let v = base.clamp(0, 255) as u8;
            let r = v;
            let g = ((x * 4) as i16 + shift).clamp(0, 255) as u8;
            let b = ((y * 4) as i16 + shift).clamp(0, 255) as u8;
            Rgb([r, g, b])
        });
        DynamicImage::ImageRgb8(buf)
    }

    #[test]
    fn phash_is_close_for_brightness_shifted_image() {
        let a = compute_phash(&make_pattern(0));
        let b = compute_phash(&make_pattern(10));
        let dist = hamming_distance_hex(&a, &b).expect("valid hashes");
        assert!(dist <= 6, "expected small distance, got {dist}");
    }
}
