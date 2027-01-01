#!/usr/bin/env python3
"""
Renders a crisp 1080x1920 (9:16) 30fps 18-second vertical promo video simulating
the real ChronoVault Android workflow (Gallery -> Duplicates 1-by-1 -> Trash Restore -> CTA)
with rich procedurally generated sample photos & burst duplicates, smooth touch ripple/cursor
animations, kinetic hook captions, and synthesized tactile audio.

Output:
  marketing/video/chronovault_android_reel_18s.mp4
  marketing/video/chronovault_android_reel_poster.jpg
"""
import math
import os
import random
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "marketing" / "video"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_MP4 = OUT_DIR / "chronovault_android_reel_18s.mp4"
OUT_POSTER = OUT_DIR / "chronovault_android_reel_poster.jpg"
ICON_PATH = ROOT / "apps" / "desktop" / "src-tauri" / "icons" / "128x128@2x.png"

W, H = 1080, 1920
FPS = 30
DURATION = 18.0
TOTAL_FRAMES = int(FPS * DURATION)

# Phone frame geometry (centered vertically with room for top hook & bottom CTA)
PHONE_W, PHONE_H = 740, 1360
PHONE_X = (W - PHONE_W) // 2
PHONE_Y = 310
SCREEN_PAD = 18
SX, SY = PHONE_X + SCREEN_PAD, PHONE_Y + SCREEN_PAD
SW, SH = PHONE_W - SCREEN_PAD * 2, PHONE_H - SCREEN_PAD * 2


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


FONT_HOOK = load_font(54, bold=True)
FONT_SUB = load_font(34, bold=False)
FONT_UI_B = load_font(26, bold=True)
FONT_UI = load_font(23, bold=False)
FONT_SM_B = load_font(20, bold=True)
FONT_SM = load_font(18, bold=False)
FONT_CTA_BIG = load_font(62, bold=True)
FONT_CTA_URL = load_font(36, bold=True)


def ease_out_cubic(x: float) -> float:
    x = max(0.0, min(1.0, x))
    return 1.0 - (1.0 - x) ** 3


def ease_in_out(x: float) -> float:
    x = max(0.0, min(1.0, x))
    return 3 * x * x - 2 * x * x * x


def make_sample_photo(seed: int, size=(340, 340), variant: str = "clean") -> Image.Image:
    """Generates vivid, realistic-feeling miniature landscape/scene photos (with optional burst blur/shift)."""
    rng = random.Random(seed)
    w, h = size
    palettes = [
        ((255, 126, 95), (254, 180, 123), (58, 38, 72)),     # golden sunset
        ((28, 124, 168), (112, 200, 224), (242, 204, 143)),  # tropical beach
        ((32, 74, 135), (120, 178, 224), (36, 78, 56)),      # alpine peaks
        ((22, 34, 62), (76, 86, 138), (244, 162, 97)),       # twilight city
        ((60, 110, 72), (168, 208, 141), (42, 68, 48)),      # forest trail
        ((186, 88, 118), (246, 196, 168), (64, 42, 66)),     # blossom dusk
        ((212, 138, 72), (248, 214, 164), (112, 64, 44)),    # warm cafe
        ((46, 96, 124), (138, 196, 212), (226, 232, 240)),   # winter lake
        ((158, 72, 132), (234, 138, 124), (48, 32, 68)),     # lavender sky
    ]
    c1, c2, c3 = palettes[seed % len(palettes)]
    img = Image.new("RGB", (w, h))
    px = img.load()
    shift = 0 if variant == "clean" else 14
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(c1[0] * (1 - t) + c2[0] * t)
        g = int(c1[1] * (1 - t) + c2[1] * t)
        b = int(c1[2] * (1 - t) + c2[2] * t)
        for x in range(w):
            px[x, y] = (r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    # Sun / Moon glow
    sun_x = int(w * rng.uniform(0.25, 0.78)) + shift
    sun_y = int(h * rng.uniform(0.22, 0.45))
    sun_r = int(w * rng.uniform(0.11, 0.16))
    for k in range(3, 0, -1):
        rr = sun_r * k
        d.ellipse((sun_x - rr, sun_y - rr, sun_x + rr, sun_y + rr), fill=(255, 245, 215, 36))
    d.ellipse((sun_x - sun_r, sun_y - sun_r, sun_x + sun_r, sun_y + sun_r), fill=(255, 250, 230, 235))

    # Layered hills / waves
    for layer in range(3):
        base_y = int(h * (0.56 + layer * 0.13))
        pts = [(0, h)]
        amp = rng.uniform(18, 42)
        freq = rng.uniform(0.012, 0.024)
        phase = rng.uniform(0, 6.28) + shift * 0.02
        for x in range(0, w + 12, 12):
            yy = int(base_y + math.sin(x * freq + phase) * amp + math.cos(x * freq * 0.5) * amp * 0.5)
            pts.append((x, yy))
        pts.append((w, h))
        shade = max(0.35, 1.0 - layer * 0.24)
        col = (int(c3[0] * shade), int(c3[1] * shade), int(c3[2] * shade), 235)
        d.polygon(pts, fill=col)

    if variant == "blur":
        img = img.filter(ImageFilter.GaussianBlur(radius=3.2))
    return img


def rounded_photo(img: Image.Image, size: tuple[int, int], radius: int = 16) -> Image.Image:
    resized = img.resize(size, Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0], size[1]), radius=radius, fill=255)
    out = Image.new("RGBA", size, (0, 0, 0, 0))
    out.paste(resized, (0, 0), mask)
    return out


def draw_centered_text(draw: ImageDraw.ImageDraw, text: str, y: int, font, fill=(255, 255, 255)):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    draw.text(((W - tw) // 2, y), text, font=font, fill=fill)


def draw_tap_ripple(draw: ImageDraw.ImageDraw, cx: int, cy: int, progress: float):
    """Animated translucent touch ripple (0..1)."""
    if progress <= 0.0 or progress >= 1.0:
        return
    r = int(18 + progress * 46)
    alpha = int(220 * (1.0 - progress))
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(225, 29, 72, alpha // 2), outline=(255, 255, 255, alpha), width=4)
    draw.ellipse((cx - 12, cy - 12, cx + 12, cy + 12), fill=(255, 255, 255, alpha))


def draw_bottom_nav(draw: ImageDraw.ImageDraw, active_tab: str, trash_count: int):
    nav_h = 112
    ny = SY + SH - nav_h
    draw.rectangle((SX, ny, SX + SW, SY + SH), fill=(248, 250, 252))
    draw.line((SX, ny, SX + SW, ny), fill=(226, 232, 240), width=2)
    tabs = [
        ("photos", "Photos"),
        ("duplicates", "Duplicates"),
        ("trash", "Trash"),
        ("more", "More"),
    ]
    tw = SW // len(tabs)
    for idx, (tid, label) in enumerate(tabs):
        cx = SX + idx * tw + tw // 2
        active = tid == active_tab
        pill_col = (225, 29, 72, 34) if active else (0, 0, 0, 0)
        if tid == "duplicates" and active:
            pill_col = (2, 132, 199, 36)
        if active:
            draw.rounded_rectangle((cx - 48, ny + 14, cx + 48, ny + 56), radius=21, fill=pill_col)
        ic_col = (225, 29, 72) if active else (100, 116, 139)
        if tid == "duplicates":
            ic_col = (2, 132, 199)
        # Minimal crisp icon glyph
        if tid == "photos":
            draw.rounded_rectangle((cx - 14, ny + 23, cx + 14, ny + 47), radius=4, outline=ic_col, width=3)
        elif tid == "duplicates":
            draw.rounded_rectangle((cx - 15, ny + 21, cx + 7, ny + 43), radius=4, outline=ic_col, width=3)
            draw.rounded_rectangle((cx - 5, ny + 27, cx + 17, ny + 49), radius=4, outline=ic_col, width=3)
        elif tid == "trash":
            draw.rounded_rectangle((cx - 11, ny + 26, cx + 11, ny + 49), radius=3, outline=ic_col, width=3)
            draw.line((cx - 15, ny + 24, cx + 15, ny + 24), fill=ic_col, width=3)
            if trash_count > 0:
                draw.rounded_rectangle((cx + 8, ny + 12, cx + 38, ny + 34), radius=11, fill=(225, 29, 72))
                bb = draw.textbbox((0, 0), str(trash_count), font=FONT_SM_B)
                draw.text((cx + 23 - (bb[2] - bb[0]) // 2, ny + 13), str(trash_count), font=FONT_SM_B, fill=(255, 255, 255))
        else:
            for k in range(3):
                yy = ny + 25 + k * 9
                draw.line((cx - 13, yy, cx + 13, yy), fill=ic_col, width=3)

        bb = draw.textbbox((0, 0), label, font=FONT_SM_B if active else FONT_SM)
        draw.text((cx - (bb[2] - bb[0]) // 2, ny + 64), label, font=FONT_SM_B if active else FONT_SM, fill=ic_col)


def generate_audio(wav_path: Path):
    """Generates a clean 18s ambient chord + tactile UI tap/chime soundtrack."""
    sr = 44100
    n_samples = int(sr * DURATION)
    # Tap timestamps (seconds)
    taps = [3.7, 6.8, 9.7, 12.6, 14.5]
    samples = [0.0] * n_samples

    # Soft warm ambient chord pad (C major 9)
    freqs = [130.81, 196.00, 246.94, 293.66, 329.63]
    for i in range(n_samples):
        t = i / sr
        env = min(1.0, t / 0.8) * min(1.0, (DURATION - t) / 1.2)
        val = 0.0
        for idx, f in enumerate(freqs):
            lfo = 0.85 + 0.15 * math.sin(2 * math.pi * (0.18 + idx * 0.05) * t)
            val += math.sin(2 * math.pi * f * t) * lfo
        samples[i] = val * 0.045 * env

    # Crisp tactile clicks/chimes at UI taps
    for tap_t in taps:
        start = int(tap_t * sr)
        length = int(0.14 * sr)
        for j in range(length):
            idx = start + j
            if idx >= n_samples:
                break
            lt = j / sr
            decay = math.exp(-lt * 28.0)
            tone = math.sin(2 * math.pi * 660.0 * lt) * 0.6 + math.sin(2 * math.pi * 990.0 * lt) * 0.4
            samples[idx] += tone * decay * 0.24

    with wave.open(str(wav_path), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        raw = bytearray()
        for s in samples:
            clamped = max(-0.95, min(0.95, s))
            raw.extend(struct.pack("<h", int(clamped * 32767)))
        wf.writeframes(raw)


def main():
    print("==> Generating sample photos & burst pairs...")
    gallery_photos = [make_sample_photo(i + 1, (320, 320), "clean") for i in range(18)]
    burst1_sharp = make_sample_photo(1, (360, 360), "clean")
    burst1_blur = make_sample_photo(1, (360, 360), "blur")
    burst2_a = make_sample_photo(2, (360, 360), "clean")
    burst2_b = make_sample_photo(2, (360, 360), "clean")
    trash_photos = [burst1_blur, make_sample_photo(4, (320, 320), "blur"), make_sample_photo(6, (320, 320), "blur")]

    app_icon = None
    if ICON_PATH.exists():
        app_icon = Image.open(ICON_PATH).convert("RGBA").resize((156, 156), Image.Resampling.LANCZOS)

    # Pre-build dark gradient background
    bg_base = Image.new("RGB", (W, H))
    bpx = bg_base.load()
    for y in range(H):
        t = y / (H - 1)
        r = int(12 * (1 - t) + 24 * t)
        g = int(16 * (1 - t) + 22 * t)
        b = int(30 * (1 - t) + 46 * t)
        for x in range(W):
            bpx[x, y] = (r, g, b)

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        wav_path = tmp / "audio.wav"
        generate_audio(wav_path)

        print(f"==> Rendering {TOTAL_FRAMES} frames at {W}x{H} ({FPS}fps)...")
        ffmpeg_cmd = [
            "ffmpeg", "-y",
            "-f", "rawvideo", "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
            "-i", "-",
            "-i", str(wav_path),
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-shortest",
            str(OUT_MP4),
        ]
        proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        for frame_idx in range(TOTAL_FRAMES):
            t = frame_idx / FPS
            canvas = bg_base.copy()
            draw = ImageDraw.Draw(canvas, "RGBA")

            if t < 14.5:
                # Subtle glow behind phone
                draw.rounded_rectangle(
                    (PHONE_X - 10, PHONE_Y - 10, PHONE_X + PHONE_W + 10, PHONE_Y + PHONE_H + 10),
                    radius=64,
                    fill=(225, 29, 72, 26),
                )
                # Phone bezel
                draw.rounded_rectangle(
                    (PHONE_X, PHONE_Y, PHONE_X + PHONE_W, PHONE_Y + PHONE_H),
                    radius=56,
                    fill=(18, 20, 28),
                    outline=(70, 78, 98),
                    width=4,
                )
                # Screen surface (Light Gallery Paper theme)
                draw.rounded_rectangle(
                    (SX, SY, SX + SW, SY + SH),
                    radius=40,
                    fill=(246, 248, 251),
                )
                # Android status bar inside screen
                draw.text((SX + 34, SY + 16), "09:41", font=FONT_SM_B, fill=(30, 41, 59))
                draw.ellipse((SX + SW // 2 - 11, SY + 16, SX + SW // 2 + 11, SY + 38), fill=(15, 23, 42))
                draw.text((SX + SW - 95, SY + 16), "5G  92%", font=FONT_SM_B, fill=(30, 41, 59))

                # --- SCENE 1: Android 3-Column Photo Gallery (0..4.5s) ---
                if t < 4.5:
                    draw_centered_text(draw, "1,300+ duplicate photos", 90, FONT_HOOK, (255, 255, 255))
                    draw_centered_text(draw, "clogging your Android phone?", 162, FONT_HOOK, (251, 113, 133))
                    draw_centered_text(draw, "Clean them 100% offline with ChronoVault", 1725, FONT_SUB, (203, 213, 225))

                    # Clean Material 3 Top App Bar
                    ty = SY + 56
                    draw.rounded_rectangle((SX + 16, ty, SX + 80, ty + 62), radius=18, fill=(255, 255, 255), outline=(226, 232, 240), width=2)
                    for k in range(3):
                        draw.line((SX + 34, ty + 21 + k * 10, SX + 62, ty + 21 + k * 10), fill=(30, 41, 59), width=3)
                    draw.rounded_rectangle((SX + 94, ty, SX + SW - 146, ty + 62), radius=31, fill=(255, 255, 255), outline=(226, 232, 240), width=2)
                    draw.text((SX + 124, ty + 18), "Search photos, folders…", font=FONT_UI, fill=(148, 163, 184))
                    draw.rounded_rectangle((SX + SW - 134, ty, SX + SW - 16, ty + 62), radius=18, fill=(16, 185, 129, 32), outline=(16, 185, 129, 140), width=2)
                    draw.text((SX + SW - 114, ty + 18), "Simple", font=FONT_UI_B, fill=(5, 150, 105))

                    # Smooth scroll offset
                    scroll_y = int(ease_in_out(min(1.0, t / 3.0)) * 220)
                    grid_top = ty + 84
                    draw.text((SX + 22, grid_top - scroll_y // 3), "Dec 2026  ·  18 photos", font=FONT_UI_B, fill=(30, 41, 59))
                    tile = (SW - 48) // 3
                    for idx, p in enumerate(gallery_photos[:12]):
                        row, col = divmod(idx, 3)
                        px_x = SX + 16 + col * (tile + 8)
                        px_y = grid_top + 44 + row * (tile + 8) - scroll_y
                        if px_y + tile < ty + 70 or px_y > SY + SH - 120:
                            continue
                        rp = rounded_photo(p, (tile, tile), radius=14)
                        canvas.paste(rp, (px_x, px_y), rp)

                    draw_bottom_nav(draw, "photos", 0)
                    # Tap Duplicates at t=3.7s
                    if t >= 3.55:
                        prog = (t - 3.55) / 0.65
                        draw_tap_ripple(draw, SX + SW // 4 + SW // 8, SY + SH - 58, prog)

                # --- SCENE 2: 1-by-1 Guided Duplicates Review (4.5..10.5s) ---
                elif t < 10.5:
                    draw_centered_text(draw, "Review bursts 1-by-1", 90, FONT_HOOK, (255, 255, 255))
                    draw_centered_text(draw, "Keep best · Trash extras", 162, FONT_HOOK, (56, 189, 248))
                    draw_centered_text(draw, "Keep All hides groups permanently", 1725, FONT_SUB, (203, 213, 225))

                    # Slim 1-row Dedupe top bar
                    ty = SY + 56
                    draw.rounded_rectangle((SX + 16, ty, SX + 78, ty + 58), radius=16, fill=(255, 255, 255), outline=(226, 232, 240), width=2)
                    draw.text((SX + 35, ty + 14), "←", font=FONT_UI_B, fill=(30, 41, 59))
                    draw.rounded_rectangle((SX + 90, ty, SX + SW - 90, ty + 58), radius=16, fill=(255, 255, 255), outline=(226, 232, 240), width=2)
                    draw.text((SX + 145, ty + 16), "Exact 0", font=FONT_UI_B, fill=(100, 116, 139))
                    draw.rounded_rectangle((SX + SW // 2 + 4, ty + 6, SX + SW - 96, ty + 52), radius=12, fill=(2, 132, 199))
                    grp_total = 443 if t < 7.2 else 442
                    draw.text((SX + SW // 2 + 48, ty + 16), f"Similar {grp_total}", font=FONT_UI_B, fill=(255, 255, 255))
                    draw.rounded_rectangle((SX + SW - 78, ty, SX + SW - 16, ty + 58), radius=16, fill=(255, 255, 255), outline=(226, 232, 240), width=2)
                    draw.text((SX + SW - 58, ty + 14), "⚙", font=FONT_UI_B, fill=(30, 41, 59))

                    # Progress bar
                    py = ty + 82
                    grp_num = 1 if t < 7.2 else 2
                    draw.text((SX + 24, py), f"Group {grp_num} of {grp_total}", font=FONT_UI_B, fill=(30, 41, 59))
                    draw.rounded_rectangle((SX + 24, py + 38, SX + SW - 24, py + 48), radius=5, fill=(226, 232, 240))
                    bar_w = int((SW - 48) * (0.18 if t < 7.2 else 0.36))
                    draw.rounded_rectangle((SX + 24, py + 38, SX + 24 + bar_w, py + 48), radius=5, fill=(225, 29, 72))

                    # Cluster Card
                    slide_x = 0
                    if 7.2 <= t < 7.65:
                        slide_x = int((1.0 - ease_out_cubic((t - 7.2) / 0.45)) * 180)
                    cy = py + 72
                    card_x = SX + 20 + slide_x
                    card_w = SW - 40
                    draw.rounded_rectangle((card_x, cy, card_x + card_w, cy + 680), radius=26, fill=(255, 255, 255), outline=(226, 232, 240), width=3)

                    is_grp1 = t < 7.2
                    draw.rounded_rectangle((card_x + 22, cy + 20, card_x + 222, cy + 56), radius=10, fill=(2, 132, 199, 30), outline=(2, 132, 199, 90), width=2)
                    draw.text((card_x + 34, cy + 26), "SIMILAR · Burst", font=FONT_SM_B, fill=(2, 132, 199))
                    draw.text((card_x + 236, cy + 26), "2 photos · 1 keep · 1 trash", font=FONT_SM, fill=(100, 116, 139))

                    # Two big side-by-side photos
                    pw = (card_w - 60) // 2
                    ph = pw
                    p_left = burst1_sharp if is_grp1 else burst2_a
                    p_right = burst1_blur if is_grp1 else burst2_b
                    for idx, (ph_img, is_keep, fname, meta) in enumerate([
                        (p_left, True, "IMG_20261231_1812.jpg", "4096×3072 · 4.2 MB"),
                        (p_right, False if is_grp1 else True, "IMG_20261231_1813.jpg", "4096×3072 · 3.9 MB"),
                    ]):
                        bx = card_x + 22 + idx * (pw + 16)
                        by = cy + 76
                        border_c = (16, 185, 129) if is_keep else (225, 29, 72)
                        draw.rounded_rectangle((bx - 4, by - 4, bx + pw + 4, by + ph + 86), radius=18, fill=(248, 250, 252), outline=border_c, width=4)
                        rp = rounded_photo(ph_img, (pw, ph), radius=14)
                        canvas.paste(rp, (bx, by), rp)
                        badge_bg = (5, 150, 105) if is_keep else (225, 29, 72)
                        badge_txt = "✓ KEEP" if is_keep else "✕ TO TRASH"
                        bb_t = draw.textbbox((0, 0), badge_txt, font=FONT_SM_B)
                        badge_w = (bb_t[2] - bb_t[0]) + 28
                        draw.rounded_rectangle((bx + 12, by + 12, bx + 12 + badge_w, by + 48), radius=10, fill=badge_bg)
                        draw.text((bx + 26, by + 19), badge_txt, font=FONT_SM_B, fill=(255, 255, 255))
                        if not is_keep:
                            draw.rounded_rectangle((bx + pw - 86, by + ph - 40, bx + pw - 10, by + ph - 10), radius=8, fill=(217, 119, 6))
                            draw.text((bx + pw - 74, by + ph - 35), "BLUR", font=FONT_SM_B, fill=(255, 255, 255))
                        draw.text((bx + 10, by + ph + 14), fname[:19] + "…", font=FONT_SM_B, fill=(30, 41, 59))
                        draw.text((bx + 10, by + ph + 44), meta, font=FONT_SM, fill=(100, 116, 139))

                    # Action Buttons (Keep All | Trash 1) — mathematically centered labels
                    btn_y = cy + 580
                    bw = (card_w - 60) // 2
                    draw.rounded_rectangle((card_x + 22, btn_y, card_x + 22 + bw, btn_y + 74), radius=18, fill=(16, 185, 129, 32), outline=(16, 185, 129, 150), width=3)
                    k_txt = "✓ Keep All (2)"
                    k_bb = draw.textbbox((0, 0), k_txt, font=FONT_UI_B)
                    draw.text((card_x + 22 + (bw - (k_bb[2] - k_bb[0])) // 2, btn_y + 23), k_txt, font=FONT_UI_B, fill=(5, 150, 105))
                    draw.rounded_rectangle((card_x + 38 + bw, btn_y, card_x + 38 + 2 * bw, btn_y + 74), radius=18, fill=(225, 29, 72, 32), outline=(225, 29, 72, 150), width=3)
                    t_txt = "Trash 1"
                    t_bb = draw.textbbox((0, 0), t_txt, font=FONT_UI_B)
                    draw.text((card_x + 38 + bw + (bw - (t_bb[2] - t_bb[0])) // 2, btn_y + 23), t_txt, font=FONT_UI_B, fill=(225, 29, 72))

                    # Tap Trash 1 at t=6.8s; Tap Keep All at t=9.7s
                    if 6.6 <= t < 7.2:
                        draw_tap_ripple(draw, card_x + 38 + bw + bw // 2, btn_y + 37, (t - 6.6) / 0.6)
                    if 9.55 <= t < 10.2:
                        draw_tap_ripple(draw, card_x + 22 + bw // 2, btn_y + 37, (t - 9.55) / 0.65)
                    if 7.2 <= t < 8.7:
                        draw.rounded_rectangle((SX + 60, SY + SH - 190, SX + SW - 60, SY + SH - 125), radius=20, fill=(15, 23, 42, 235))
                        draw.text((SX + 115, SY + SH - 170), "✓ Moved 1 photo to Trash · Undo", font=FONT_UI_B, fill=(255, 255, 255))
                    if 9.9 <= t < 10.5:
                        draw.rounded_rectangle((SX + 44, SY + SH - 190, SX + SW - 44, SY + SH - 125), radius=20, fill=(5, 150, 105, 240))
                        draw.text((SX + 82, SY + SH - 170), "✓ Kept all 2 · Won't show again", font=FONT_UI_B, fill=(255, 255, 255))

                    draw_bottom_nav(draw, "duplicates", 1 if t >= 7.2 else 0)

                # --- SCENE 3: Safe Trash Review & Instant Restore (10.5..14.5s) ---
                else:
                    draw_centered_text(draw, "Nothing deleted until", 90, FONT_HOOK, (255, 255, 255))
                    draw_centered_text(draw, "YOU confirm in Trash", 162, FONT_HOOK, (52, 211, 153))
                    draw_centered_text(draw, "1-tap Restore · Keeps your scroll spot", 1725, FONT_SUB, (203, 213, 225))

                    ty = SY + 56
                    draw.rounded_rectangle((SX + 20, ty, SX + SW - 20, ty + 150), radius=22, fill=(225, 29, 72, 24), outline=(225, 29, 72, 95), width=2)
                    rem = 3 if t < 12.8 else 2
                    draw.text((SX + 42, ty + 20), f"{rem} photos in Trash (~11.4 MB)", font=FONT_UI_B, fill=(30, 41, 59))
                    draw.text((SX + 42, ty + 54), "Tap Restore to keep, or Empty Trash.", font=FONT_SM, fill=(100, 116, 139))
                    draw.rounded_rectangle((SX + 42, ty + 88, SX + 290, ty + 134), radius=14, fill=(225, 29, 72))
                    draw.text((SX + 64, ty + 100), f"Empty Trash ({rem})", font=FONT_SM_B, fill=(255, 255, 255))

                    # Trash 3-column tiles with sleek green Restore pills
                    grid_y = ty + 184
                    tile = (SW - 56) // 3
                    visible_trash = trash_photos if t < 12.8 else trash_photos[1:]
                    for idx, tp in enumerate(visible_trash):
                        px_x = SX + 20 + idx * (tile + 8)
                        rp = rounded_photo(tp, (tile, tile), radius=16)
                        canvas.paste(rp, (px_x, grid_y), rp)
                        draw.rounded_rectangle((px_x + 10, grid_y + tile - 50, px_x + tile - 10, grid_y + tile - 10), radius=12, fill=(5, 150, 105, 235))
                        draw.text((px_x + 48, grid_y + tile - 41), "↺ Restore", font=FONT_SM_B, fill=(255, 255, 255))

                    # Tap Restore on first tile at t=12.6s
                    if 12.4 <= t < 12.95:
                        draw_tap_ripple(draw, SX + 20 + tile // 2, grid_y + tile - 30, (t - 12.4) / 0.55)
                    if t >= 12.85:
                        draw.rounded_rectangle((SX + 70, SY + SH - 190, SX + SW - 70, SY + SH - 125), radius=20, fill=(5, 150, 105, 240))
                        draw.text((SX + 115, SY + SH - 170), "✓ Restored to Library · Undo", font=FONT_UI_B, fill=(255, 255, 255))

                    draw_bottom_nav(draw, "trash", rem)

            # --- SCENE 4: Outro CTA (14.5..18.0s) ---
            else:
                alpha_f = ease_out_cubic((t - 14.5) / 0.55)
                if app_icon:
                    canvas.paste(app_icon, ((W - 156) // 2, 540), app_icon)
                draw_centered_text(draw, "ChronoVault", 740, FONT_CTA_BIG, (255, 255, 255))
                draw_centered_text(draw, "100% Offline · Zero Ads · Free", 835, FONT_SUB, (52, 211, 153))
                draw_centered_text(draw, "Windows · macOS · Linux · Android", 905, FONT_SUB, (203, 213, 225))
                draw_centered_text(draw, "English & Български", 965, FONT_SUB, (148, 163, 184))

                # Glowing CTA pill
                pill_w = 780
                px1 = (W - pill_w) // 2
                draw.rounded_rectangle((px1, 1080, px1 + pill_w, 1185), radius=52, fill=(225, 29, 72, int(255 * alpha_f)))
                draw_centered_text(draw, "chronovault.loshkotel.workers.dev", 1112, FONT_CTA_URL, (255, 255, 255))

            # Save poster frame at t=6.0s (peak Duplicates 1-by-1 showcase)
            if frame_idx == int(6.0 * FPS):
                canvas.save(OUT_POSTER, quality=92)

            assert proc.stdin is not None
            proc.stdin.write(canvas.tobytes())

        assert proc.stdin is not None
        proc.stdin.close()
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"ffmpeg exited with code {ret}")

    size_mb = OUT_MP4.stat().st_size / (1024 * 1024)
    print(f"==> DONE! Vertical Reel ready at: {OUT_MP4} ({size_mb:.2f} MB)")
    print(f"==> Poster frame saved at:        {OUT_POSTER}")


if __name__ == "__main__":
    main()
