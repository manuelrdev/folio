//! Fast cover palette extraction (median-cut) with WCAG-safe accent generation.
use image::{DynamicImage, GenericImageView};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Palette {
    pub dominant: String,
    pub vibrant: String,
    pub light_vibrant: String,
    pub dark_muted: String,
    pub accent_safe: String,
}

type Rgb = [f64; 3];

fn hex(c: Rgb) -> String {
    format!(
        "#{:02x}{:02x}{:02x}",
        c[0].round().clamp(0.0, 255.0) as u8,
        c[1].round().clamp(0.0, 255.0) as u8,
        c[2].round().clamp(0.0, 255.0) as u8
    )
}

fn to_hsl(c: Rgb) -> (f64, f64, f64) {
    let r = c[0] / 255.0;
    let g = c[1] / 255.0;
    let b = c[2] / 255.0;
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if (max - min).abs() < 1e-9 {
        return (0.0, 0.0, l);
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == r {
        ((g - b) / d + if g < b { 6.0 } else { 0.0 }) / 6.0
    } else if max == g {
        ((b - r) / d + 2.0) / 6.0
    } else {
        ((r - g) / d + 4.0) / 6.0
    };
    (h, s, l)
}

fn from_hsl(h: f64, s: f64, l: f64) -> Rgb {
    if s <= 0.0 {
        return [l * 255.0; 3];
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |mut t: f64| {
        if t < 0.0 { t += 1.0 }
        if t > 1.0 { t -= 1.0 }
        if t < 1.0 / 6.0 { p + (q - p) * 6.0 * t }
        else if t < 0.5 { q }
        else if t < 2.0 / 3.0 { p + (q - p) * (2.0 / 3.0 - t) * 6.0 }
        else { p }
    };
    [f(h + 1.0 / 3.0) * 255.0, f(h) * 255.0, f(h - 1.0 / 3.0) * 255.0]
}

fn luminance(c: Rgb) -> f64 {
    let ch = |v: f64| {
        let v = v / 255.0;
        if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])
}

pub fn contrast(a: Rgb, b: Rgb) -> f64 {
    let (la, lb) = (luminance(a), luminance(b));
    let (hi, lo) = if la > lb { (la, lb) } else { (lb, la) };
    (hi + 0.05) / (lo + 0.05)
}

struct ColorBox {
    px: Vec<Rgb>,
}

impl ColorBox {
    fn range(&self) -> (usize, f64) {
        let mut best = (0, 0.0);
        for ch in 0..3 {
            let (mut lo, mut hi) = (255.0f64, 0.0f64);
            for p in &self.px {
                lo = lo.min(p[ch]);
                hi = hi.max(p[ch]);
            }
            if hi - lo > best.1 {
                best = (ch, hi - lo);
            }
        }
        best
    }
    fn avg(&self) -> Rgb {
        let n = self.px.len().max(1) as f64;
        let mut s = [0.0; 3];
        for p in &self.px {
            for i in 0..3 {
                s[i] += p[i];
            }
        }
        [s[0] / n, s[1] / n, s[2] / n]
    }
}

fn median_cut(px: Vec<Rgb>, count: usize) -> Vec<(Rgb, usize)> {
    let mut boxes = vec![ColorBox { px }];
    while boxes.len() < count {
        // split the box with the largest (range * population)
        let (idx, _) = match boxes
            .iter()
            .enumerate()
            .filter(|(_, b)| b.px.len() > 1)
            .map(|(i, b)| (i, b.range().1 * (b.px.len() as f64).sqrt()))
            .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap())
        {
            Some(v) => v,
            None => break,
        };
        let mut b = boxes.swap_remove(idx);
        let (ch, _) = b.range();
        b.px.sort_by(|x, y| x[ch].partial_cmp(&y[ch]).unwrap());
        let right = b.px.split_off(b.px.len() / 2);
        boxes.push(b);
        boxes.push(ColorBox { px: right });
    }
    boxes.iter().map(|b| (b.avg(), b.px.len())).collect()
}

const SURFACE: Rgb = [17.0, 23.0, 32.0]; // #111720
const DARK_TEXT: Rgb = [6.0, 12.0, 16.0];

/// Push lightness until the colour reaches >= 4.5:1 against the dark surface
/// and dark button text also reaches >= 4.5:1 on it.
pub fn make_accent_safe(c: Rgb) -> Rgb {
    let (h, s, mut l) = to_hsl(c);
    let s = s.max(0.45).min(0.9);
    let mut out = from_hsl(h, s, l);
    for _ in 0..60 {
        if contrast(out, SURFACE) >= 4.5 && contrast(out, DARK_TEXT) >= 4.5 {
            break;
        }
        l = (l + 0.02).min(0.95);
        out = from_hsl(h, s, l);
    }
    out
}

pub fn extract(img: &DynamicImage) -> Palette {
    let small = img.thumbnail(64, 64);
    let mut px = Vec::with_capacity((small.width() * small.height()) as usize);
    for (_, _, p) in small.pixels() {
        if p[3] < 128 {
            continue;
        }
        px.push([p[0] as f64, p[1] as f64, p[2] as f64]);
    }
    if px.is_empty() {
        px.push([16.0, 217.0, 168.0]);
    }
    let mut swatches = median_cut(px, 12);
    swatches.sort_by(|a, b| b.1.cmp(&a.1));
    let total: usize = swatches.iter().map(|s| s.1).sum::<usize>().max(1);
    let dominant = swatches[0].0;

    let score = |target_l: f64, target_s: f64, c: &(Rgb, usize)| {
        let (_, s, l) = to_hsl(c.0);
        let pop = c.1 as f64 / total as f64;
        (1.0 - (s - target_s).abs()) * 3.0 + (1.0 - (l - target_l).abs()) * 6.5 + pop * 1.0
    };
    let pick = |tl: f64, ts: f64, min_s: f64| -> Option<Rgb> {
        swatches
            .iter()
            .filter(|c| to_hsl(c.0).1 >= min_s)
            .max_by(|a, b| score(tl, ts, a).partial_cmp(&score(tl, ts, b)).unwrap())
            .map(|c| c.0)
    };
    let vibrant = pick(0.5, 1.0, 0.35).unwrap_or_else(|| {
        let (h, s, _) = to_hsl(dominant);
        from_hsl(h, (s + 0.3).min(1.0), 0.5)
    });
    let light_vibrant = pick(0.74, 1.0, 0.35).unwrap_or_else(|| {
        let (h, s, _) = to_hsl(vibrant);
        from_hsl(h, s, 0.74)
    });
    let dark_muted = pick(0.2, 0.3, 0.0).unwrap_or_else(|| {
        let (h, _, _) = to_hsl(dominant);
        from_hsl(h, 0.3, 0.18)
    });
    let accent_safe = make_accent_safe(vibrant);
    Palette {
        dominant: hex(dominant),
        vibrant: hex(vibrant),
        light_vibrant: hex(light_vibrant),
        dark_muted: hex(dark_muted),
        accent_safe: hex(accent_safe),
    }
}
