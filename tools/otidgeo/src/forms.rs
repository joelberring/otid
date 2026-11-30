//! Kartritarens kurvyta (ägaren 2026-11-30, `claude/plan-otidgeo-lasbara-kurvor-2026-11-30.md`).
//!
//! En kartritare förenklar där inget händer och behåller det löparen ser i fart: näsor, svackor,
//! gropar, kullar och avsatser. Ytan som kurvorna dras på byggs därför av två lager:
//!
//! 1. en ren grundyta (Gauss `form_base_m`, ca 6 m i skog) som ger lugna kurvor överallt,
//! 2. en formyta (Gauss `form_detail_m`, ca 1,5 m) som har formerna men inte stenar och rötter.
//!
//! Skillnaden mellan dem är terrängens former. En form räknas bara om den är tillräckligt hög
//! (`form_min_rise_m`, mätt mot omgivningen inom ca 2 × grundytans σ) och stor (`form_min_area_m2`); slutna sänkor på formytan räknas om de är
//! minst `pit_min_depth_m` djupa. Där en form räknas blandas formytan in med en mjuk vikt, annars
//! gäller grundytan. Profilerna styr trösklarna, inte utjämningen, så linjerna blir lika rena i alla.

use crate::dem::gaussian_blur_f32;
use crate::types::EngineConfig;
use rayon::prelude::*;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Kurvytan och formvikten (0 = jämn mark, 1 = här händer något).
pub struct FormSurface {
    pub contour_z: Vec<f32>,
    pub weight: Vec<f32>,
}

/// Omgivningen som formens höjd mäts mot, i grundytans σ.
const DETECT_FACTOR: f32 = 2.0;
/// Tröskel (m) för att en form ska få växa ut från sin topp (hysteres).
const GROW_M: f32 = 0.3;
/// Lyftet tar kurvan så här långt förbi toppen (m), så att ringen omsluter kullens topp.
const RING_MARGIN_M: f32 = 0.35;
/// Största form (m²) som får lyftas till en ring.
const MAX_LIFT_AREA_M2: f64 = 2500.0;
/// Minsta djup (m) för att en cell räknas till en sluten sänka.
const PIT_GROW_M: f32 = 0.2;
/// Minsta yta (m²) för en sluten sänka.
const PIT_MIN_AREA_M2: f64 = 30.0;

pub fn build_form_surface(filled: &[f32], outlet: &[u8], w: usize, h: usize, cell: f64, config: &EngineConfig) -> FormSurface {
    let base_sigma = (config.form_base_m / cell) as f32;
    let detail_sigma = (config.form_detail_m / cell) as f32;
    let zb = gaussian_blur_f32(filled, w, h, base_sigma);
    let zs = gaussian_blur_f32(filled, w, h, detail_sigma);
    let d: Vec<f32> = zs.par_iter().zip(zb.par_iter()).map(|(&s, &b)| s - b).collect();
    // Formens höjd mäts mot en bredare omgivning (dubbla grundytans σ): en kulle på 20–30 m
    // ser annars lägre ut än den är, eftersom grundytan själv bara är utjämnad ca 6 m.
    let around = gaussian_blur_f32(filled, w, h, base_sigma * DETECT_FACTOR);
    let rel: Vec<f32> = zs.par_iter().zip(around.par_iter()).map(|(&s, &a)| s - a).collect();
    drop(around);

    let cell_area = cell * cell;
    let min_cells = (config.form_min_area_m2 / cell_area).ceil() as usize;
    let rise = config.form_min_rise_m as f32;
    let mut mask = vec![0u8; w * h];
    let mut lift = vec![0f32; w * h];
    let iv = config.interval as f32;
    let offset = config.level_offset as f32;
    let lift_max = config.knoll_lift_m as f32;
    let max_lift_cells = (MAX_LIFT_AREA_M2 / cell_area) as usize;
    for sign in [1.0f32, -1.0] {
        let grow: Vec<u8> = rel.iter().map(|&v| u8::from(sign * v > GROW_M)).collect();
        keep_components(&grow, w, h, &mut mask, |cells| {
            let keep = cells.len() >= min_cells && cells.iter().any(|&i| sign * rel[i] >= rise);
            // Kartritarens ring: en tydlig kulle (eller grop) vars topp (botten) slutar strax före en
            // kurvnivå lyfts (sänks) så att nivån ger en ring runt toppen. Bara små former.
            if keep && lift_max > 0.0 && cells.len() <= max_lift_cells && compact(cells, w) {
                let top = cells.iter().map(|&i| sign * zs[i]).fold(f32::MIN, f32::max);
                let level = if sign > 0.0 {
                    ((top - offset) / iv).ceil() * iv + offset
                } else {
                    -(((-top - offset) / iv).floor() * iv + offset)
                };
                let gap = level - top;
                if gap > 0.0 && gap <= lift_max {
                    for &i in cells {
                        lift[i] = sign * (gap + RING_MARGIN_M);
                    }
                }
            }
            keep
        });
    }
    if config.pit_min_depth_m > 0.0 {
        let depth = depression_depth(&zs, outlet, w, h);
        let pit_cells = (PIT_MIN_AREA_M2 / cell_area).ceil() as usize;
        let pit_depth = config.pit_min_depth_m as f32;
        let grow: Vec<u8> = depth.iter().map(|&v| u8::from(v > PIT_GROW_M)).collect();
        keep_components(&grow, w, h, &mut mask, |cells| {
            cells.len() >= pit_cells && cells.iter().any(|&i| depth[i] >= pit_depth)
        });
    }

    // Mjuk övergång (ca 3 m) så att formerna inte får kanter där vikten slår om.
    let feather = (3.0 / cell) as f32;
    let soft = gaussian_blur_f32(&mask.iter().map(|&m| f32::from(m)).collect::<Vec<_>>(), w, h, feather);
    let weight: Vec<f32> = soft.par_iter().map(|&v| (v * 1.6).clamp(0.0, 1.0)).collect();
    let gain = config.form_gain as f32;
    // Lyftet läggs på med samma mjuka övergång; det är begränsat av `knoll_lift_m` och höjdvakten.
    let lift = gaussian_blur_f32(&lift, w, h, feather * 0.7);
    let contour_z = (0..w * h).into_par_iter().map(|i| zb[i] + gain * weight[i] * d[i] + weight[i] * lift[i]).collect();
    FormSurface { contour_z, weight }
}

/// Markerar (i `out`) de sammanhängande områdena i `grow` (8-grannar) som `keep` godtar.
fn keep_components(grow: &[u8], w: usize, h: usize, out: &mut [u8], mut keep: impl FnMut(&[usize]) -> bool) {
    let mut seen = vec![false; w * h];
    let mut stack = Vec::new();
    let mut cells = Vec::new();
    for start in 0..w * h {
        if grow[start] == 0 || seen[start] {
            continue;
        }
        cells.clear();
        seen[start] = true;
        stack.push(start);
        while let Some(i) = stack.pop() {
            cells.push(i);
            let (r, c) = (i / w, i % w);
            for dr in -1isize..=1 {
                for dc in -1isize..=1 {
                    let (nr, nc) = (r as isize + dr, c as isize + dc);
                    if nr < 0 || nc < 0 || nr as usize >= h || nc as usize >= w {
                        continue;
                    }
                    let j = nr as usize * w + nc as usize;
                    if grow[j] != 0 && !seen[j] {
                        seen[j] = true;
                        stack.push(j);
                    }
                }
            }
        }
        if keep(&cells) {
            for &i in &cells {
                out[i] = 1;
            }
        }
    }
}

/// Rund nog för en ring: förhållandet mellan formens längd och bredd (ur andra moment) högst 3.
/// Avlånga ryggar visas hellre med hjälpkurva eller avlång kulle än med en lyft ring.
fn compact(cells: &[usize], w: usize) -> bool {
    let n = cells.len() as f64;
    let (mut sx, mut sy) = (0.0, 0.0);
    for &i in cells {
        sx += (i % w) as f64;
        sy += (i / w) as f64;
    }
    let (mx, my) = (sx / n, sy / n);
    let (mut xx, mut yy, mut xy) = (0.0, 0.0, 0.0);
    for &i in cells {
        let (dx, dy) = ((i % w) as f64 - mx, (i / w) as f64 - my);
        xx += dx * dx;
        yy += dy * dy;
        xy += dx * dy;
    }
    let (a, b, c) = (xx / n, yy / n, xy / n);
    let disc = ((a - b) * (a - b) / 4.0 + c * c).sqrt();
    let (l1, l2) = ((a + b) / 2.0 + disc, ((a + b) / 2.0 - disc).max(1e-6));
    l1 / l2 <= 9.0
}

/// Ordning för f32 som heltal (fungerar också för negativa höjder).
#[inline]
fn key(v: f32) -> u32 {
    let b = v.to_bits();
    if b & 0x8000_0000 != 0 { !b } else { b | 0x8000_0000 }
}

/// Djupet (m) i slutna sänkor: sänkfyllning («priority flood») från kanten och från
/// `outlet` (vatten och mark utanför kartan), minus ytan.
pub fn depression_depth(z: &[f32], outlet: &[u8], w: usize, h: usize) -> Vec<f32> {
    let mut filled = vec![f32::NAN; w * h];
    let mut heap = BinaryHeap::new();
    for i in 0..w * h {
        let (r, c) = (i / w, i % w);
        if r == 0 || c == 0 || r + 1 == h || c + 1 == w || outlet[i] != 0 {
            filled[i] = z[i];
            heap.push(Reverse((key(z[i]), i)));
        }
    }
    while let Some(Reverse((_, i))) = heap.pop() {
        let level = filled[i];
        let (r, c) = (i / w, i % w);
        for (dr, dc) in [(-1isize, 0isize), (1, 0), (0, -1), (0, 1)] {
            let (nr, nc) = (r as isize + dr, c as isize + dc);
            if nr < 0 || nc < 0 || nr as usize >= h || nc as usize >= w {
                continue;
            }
            let j = nr as usize * w + nc as usize;
            if filled[j].is_nan() {
                filled[j] = z[j].max(level);
                heap.push(Reverse((key(filled[j]), j)));
            }
        }
    }
    filled.iter().zip(z).map(|(&f, &v)| (f - v).max(0.0)).collect()
}

#[cfg(test)]
mod tests {
    use crate::contours::extract_contours;
    use crate::dem::prepare_dem;
    use crate::geometry::resample_uniform;
    use crate::types::{ContourLine, ContourProfile, DemGrid, EngineConfig, WorldTransform};

    /// Kullar och sluttningar (formerna), plus valfri mikrorelief: stenar och rötter på 1–3 m,
    /// 0,15 m, som inte syns i skogen och inte hör hemma i kurvorna.
    fn terrain(micro: f32) -> DemGrid {
        let (w, h) = (240usize, 240usize);
        let mut seed = 12_345u64;
        let mut noise = vec![0f32; w * h];
        for v in noise.iter_mut() {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            *v = ((seed >> 33) as f32 / (1u64 << 31) as f32) - 0.5;
        }
        let noise = crate::dem::gaussian_blur_f32(&noise, w, h, 0.8);
        let sd = (noise.iter().map(|v| v * v).sum::<f32>() / noise.len() as f32).sqrt();
        let mut z = vec![0f32; w * h];
        for r in 0..h {
            for c in 0..w {
                let (x, y) = (c as f64, r as f64);
                let hill = |hx: f64, hy: f64, a: f64, s: f64| a * (-((x - hx).powi(2) + (y - hy).powi(2)) / (2.0 * s * s)).exp();
                let zz = 20.0 + 0.03 * x + hill(80.0, 90.0, 16.0, 30.0) + hill(170.0, 150.0, 11.0, 25.0) + hill(150.0, 60.0, -6.0, 20.0)
                    + 1.2 * (x / 9.0).sin() * (y / 11.0).sin();
                z[r * w + c] = zz as f32 + micro * noise[r * w + c] / sd;
            }
        }
        DemGrid {
            width: w,
            height: h,
            world: WorldTransform { cell: 1.0, x0: 600_000.5, y0: 6_600_000.0 + h as f64 - 0.5 },
            z,
            valid: vec![1u8; w * h],
            water: vec![0u8; w * h],
            wet: vec![0u8; w * h],
        }
    }

    /// Grader riktningsändring per 15 m (provat var 3:e m), som i `claude/otidgeo-analys-2026-11-30.md`.
    fn crookedness(lines: &[ContourLine]) -> f64 {
        let (mut turn, mut len) = (0.0f64, 0.0f64);
        for l in lines {
            let r = resample_uniform(&l.points, l.closed, 3.0);
            if r.len() < 6 {
                continue;
            }
            let heading: Vec<f64> = r.windows(2).map(|p| (p[1][1] - p[0][1]).atan2(p[1][0] - p[0][0])).collect();
            for hw in heading.windows(2) {
                let mut d = hw[1] - hw[0];
                while d > std::f64::consts::PI { d -= 2.0 * std::f64::consts::PI; }
                while d < -std::f64::consts::PI { d += 2.0 * std::f64::consts::PI; }
                turn += d.abs().to_degrees();
                len += 3.0;
            }
        }
        turn / len.max(1.0) * 15.0
    }

    fn run(dem: &DemGrid, profile: ContourProfile) -> Vec<ContourLine> {
        let mut cfg = EngineConfig::defaults_for_interval(5.0);
        cfg.apply_profile(profile);
        extract_contours(&prepare_dem(dem, &cfg), &cfg).0
    }

    #[test]
    fn stones_and_roots_do_not_make_the_contours_jagged() {
        let clean = terrain(0.0);
        let rough = terrain(0.15);
        let mut prev = f64::INFINITY;
        for profile in [
            ContourProfile::VeryDetailed,
            ContourProfile::Detailed,
            ContourProfile::Normal,
            ContourProfile::Generalized,
            ContourProfile::VeryGeneralized,
        ] {
            let (k_clean, k_rough) = (crookedness(&run(&clean, profile)), crookedness(&run(&rough, profile)));
            // Mikroreliefen får inte synas: högst 30 % krokigare än samma terräng utan den.
            // (Före omgörningen 2026-11-30 var Detaljerad nästan tre gånger så krokig.)
            assert!(k_rough < k_clean * 1.3 + 3.0, "{profile:?}: {k_rough:.0} °/15 m med mikrorelief mot {k_clean:.0} utan");
            assert!(k_rough <= prev + 2.0, "{profile:?}: krokigheten ska inte öka mot grövre profiler ({k_rough:.0} > {prev:.0})");
            prev = k_rough;
        }
    }

    #[test]
    fn a_clear_small_knoll_just_below_a_level_gets_its_ring_in_detailed_but_not_in_very_generalized() {
        // En kulle 1,6 m över omgivningen, ca 30 m bred, med toppen 0,4 m under nivån 55 m.
        let (w, h) = (120usize, 120usize);
        let mut z = vec![0f32; w * h];
        for r in 0..h {
            for c in 0..w {
                let d2 = (c as f64 - 60.0).powi(2) + (r as f64 - 60.0).powi(2);
                z[r * w + c] = (53.0 + 1.6 * (-d2 / (2.0 * 8.0 * 8.0)).exp()) as f32;
            }
        }
        let dem = DemGrid {
            width: w,
            height: h,
            world: WorldTransform { cell: 1.0, x0: 600_000.5, y0: 6_600_000.0 + h as f64 - 0.5 },
            z,
            valid: vec![1u8; w * h],
            water: vec![0u8; w * h],
            wet: vec![0u8; w * h],
        };
        let ring_at_55 = |p| run(&dem, p).iter().any(|l| l.closed && (l.elevation - 55.0).abs() < 1e-6);
        assert!(ring_at_55(ContourProfile::Detailed), "Kartritaren ger kullen en ring");
        assert!(!ring_at_55(ContourProfile::VeryGeneralized), "Mycket generaliserad lyfter inga kullar");
    }

    #[test]
    fn depression_depth_finds_a_closed_pit() {
        let (w, h) = (40usize, 40usize);
        let mut z = vec![10f32; w * h];
        z[20 * w + 20] = 9.0;
        z[20 * w + 21] = 9.4;
        let d = super::depression_depth(&z, &vec![0u8; w * h], w, h);
        assert!((d[20 * w + 20] - 1.0).abs() < 1e-6 && (d[20 * w + 21] - 0.6).abs() < 1e-6);
        assert!(d[5 * w + 5].abs() < 1e-6);
    }
}
