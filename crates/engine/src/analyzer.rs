use image::imageops::FilterType;
use image::DynamicImage;

use crate::models::AutoCategory;

pub struct AnalysisMetrics {
    pub auto_category: AutoCategory,
    pub sharpness: f64,
    pub brightness: f64,
    pub is_blurry: bool,
    pub is_dark: bool,
}

const SCREENSHOT_DIMS: &[(u32, u32)] = &[
    (1920, 1080),
    (2560, 1440),
    (3840, 2160),
    (1366, 768),
    (1280, 720),
    (1440, 900),
    (1680, 1050),
    (1170, 2532),
    (1080, 2400),
    (1284, 2778),
    (1080, 1920),
    (1080, 2340),
];

fn matches_any_substring(hay_lower: &str, needles: &[&str]) -> bool {
    needles.iter().any(|n| hay_lower.contains(n))
}

fn is_messaging_path(path_lower: &str, name_lower: &str) -> bool {
    if matches_any_substring(
        path_lower,
        &[
            "whatsapp",
            "telegram",
            "viber",
            "fb_img",
            "signal-",
            "messenger",
        ],
    ) {
        return true;
    }
    if name_lower.starts_with("photo_20") && path_lower.contains("telegram") {
        return true;
    }
    // Common WhatsApp pattern: IMG-20260714-WA0001.jpg or ...-wa1234...
    if let Some(idx) = name_lower.find("-wa") {
        let rest = &name_lower[idx + 3..];
        return rest.chars().take(4).all(|c| c.is_ascii_digit()) && rest.len() >= 4;
    }
    false
}

fn is_screenshot_path(path_lower: &str, name_lower: &str) -> bool {
    matches_any_substring(
        name_lower,
        &[
            "screenshot",
            "screen_shot",
            "screen shot",
            "snip",
            "screencap",
            "screen_cap",
            "capture_",
        ],
    ) || matches_any_substring(
        path_lower,
        &["/screenshots/", "screenshots/", "/screen_shots/", "/snips/"],
    )
}

fn is_document_filename(name_lower: &str) -> bool {
    matches_any_substring(
        name_lower,
        &[
            "receipt", "scan", "invoice", "ticket", "passport", "contract", "bill", "note", "doc",
        ],
    )
}

/// Fast pure-Rust analyzer (~1-2 ms per photo on downscaled grayscale) that separates
/// screenshots, messaging images, documents/scans, blurry shots, and too-dark frames.
pub fn analyze_image(
    img: &DynamicImage,
    file_name: &str,
    ext_lower: &str,
    width: u32,
    height: u32,
) -> AnalysisMetrics {
    analyze_image_with_path(img, file_name, file_name, ext_lower, width, height)
}

pub fn analyze_image_with_path(
    img: &DynamicImage,
    rel_path: &str,
    file_name: &str,
    ext_lower: &str,
    width: u32,
    height: u32,
) -> AnalysisMetrics {
    let thumb = img.resize(256, 256, FilterType::Triangle).to_luma8();
    let tw = thumb.width() as usize;
    let th = thumb.height() as usize;
    let total = (tw * th).max(1) as f64;

    let mut sum_luma = 0.0f64;
    let mut bright_pixels = 0u64;
    for p in thumb.pixels() {
        let v = p[0] as f64;
        sum_luma += v;
        if v > 215.0 {
            bright_pixels += 1;
        }
    }
    let brightness = sum_luma / total;
    let bright_ratio = bright_pixels as f64 / total;

    // 3x3 Laplacian variance for sharpness / blur detection
    let mut sharpness = 0.0f64;
    if tw >= 3 && th >= 3 {
        let mut lap_sum = 0.0f64;
        let mut lap_sq_sum = 0.0f64;
        let mut count = 0.0f64;
        for y in 1..(th - 1) {
            for x in 1..(tw - 1) {
                let c = thumb.get_pixel(x as u32, y as u32)[0] as f64;
                let u = thumb.get_pixel(x as u32, (y - 1) as u32)[0] as f64;
                let d = thumb.get_pixel(x as u32, (y + 1) as u32)[0] as f64;
                let l = thumb.get_pixel((x - 1) as u32, y as u32)[0] as f64;
                let r = thumb.get_pixel((x + 1) as u32, y as u32)[0] as f64;
                let lap = u + d + l + r - 4.0 * c;
                lap_sum += lap;
                lap_sq_sum += lap * lap;
                count += 1.0;
            }
        }
        if count > 0.0 {
            let mean = lap_sum / count;
            sharpness = (lap_sq_sum / count) - (mean * mean);
        }
    }

    let name_lower = file_name.to_ascii_lowercase();
    let path_lower = rel_path.to_ascii_lowercase();
    let is_screen_dim = SCREENSHOT_DIMS
        .iter()
        .any(|&(sw, sh)| (width == sw && height == sh) || (width == sh && height == sw));

    let auto_category = if is_screenshot_path(&path_lower, &name_lower)
        || (ext_lower == "png" && is_screen_dim)
    {
        AutoCategory::Screenshot
    } else if is_messaging_path(&path_lower, &name_lower) {
        AutoCategory::Messaging
    } else if is_document_filename(&name_lower) || (bright_ratio > 0.72 && sharpness > 60.0) {
        AutoCategory::Document
    } else {
        AutoCategory::Photo
    };

    // Only flag blurriness on real camera photos (screenshots/docs naturally have flat regions).
    let is_blurry = auto_category == AutoCategory::Photo && sharpness < 32.0;
    let is_dark = brightness < 34.0;

    AnalysisMetrics {
        auto_category,
        sharpness: (sharpness * 100.0).round() / 100.0,
        brightness: (brightness * 100.0).round() / 100.0,
        is_blurry,
        is_dark,
    }
}

pub fn fallback_category(file_name: &str) -> AutoCategory {
    fallback_category_with_path(file_name, file_name)
}

pub fn fallback_category_with_path(rel_path: &str, file_name: &str) -> AutoCategory {
    let lower = file_name.to_ascii_lowercase();
    let path_lower = rel_path.to_ascii_lowercase();
    if is_screenshot_path(&path_lower, &lower) {
        AutoCategory::Screenshot
    } else if is_messaging_path(&path_lower, &lower) {
        AutoCategory::Messaging
    } else if is_document_filename(&lower) {
        AutoCategory::Document
    } else {
        AutoCategory::Photo
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    #[test]
    fn detects_screenshot_messaging_doc_blurry_and_dark() {
        let dark = DynamicImage::ImageRgb8(ImageBuffer::from_pixel(128, 128, Rgb([10, 10, 12])));
        let m_dark = analyze_image(&dark, "pocket_shot.jpg", "jpg", 128, 128);
        assert_eq!(m_dark.auto_category, AutoCategory::Photo);
        assert!(m_dark.is_dark);
        assert!(m_dark.is_blurry);

        let white_doc = DynamicImage::ImageRgb8(ImageBuffer::from_fn(200, 200, |x, y| {
            if y % 20 < 3 && x > 20 && x < 180 {
                Rgb([20, 20, 20])
            } else {
                Rgb([248, 248, 245])
            }
        }));
        let m_doc = analyze_image(&white_doc, "img_0042.jpg", "jpg", 200, 200);
        assert_eq!(m_doc.auto_category, AutoCategory::Document);
        assert!(!m_doc.is_blurry);

        let m_wa = analyze_image(&white_doc, "IMG-20260714-WA0008.jpg", "jpg", 200, 200);
        assert_eq!(m_wa.auto_category, AutoCategory::Messaging);

        let m_ss = analyze_image(&dark, "Screenshot_2026.png", "png", 1920, 1080);
        assert_eq!(m_ss.auto_category, AutoCategory::Screenshot);
    }
}
