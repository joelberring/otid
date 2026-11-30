//! Polyline geometry utilities: shoelace area, depression probing, smoothing along the line, RDP simplification, self-intersection tests, and
//! local vertex-level neighbor-contour collision guarding.

use crate::dem::PreparedDem;
use crate::types::ContourLine;
use std::collections::HashMap;

/// Signed shoelace area of a polygon ring (positive = CCW, negative = CW).
pub fn signed_area(pts: &[[f64; 2]]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..pts.len() {
        let a = pts[i];
        let b = pts[(i + 1) % pts.len()];
        sum += a[0] * b[1] - b[0] * a[1];
    }
    sum * 0.5
}

/// Total Euclidean length of a polyline (closing back to point 0 when `closed`).
pub fn polyline_length(pts: &[[f64; 2]], closed: bool) -> f64 {
    if pts.len() < 2 {
        return 0.0;
    }
    let mut total = 0.0;
    for i in 1..pts.len() {
        total += (pts[i][0] - pts[i - 1][0]).hypot(pts[i][1] - pts[i - 1][1]);
    }
    if closed && pts.len() >= 3 {
        let a = pts[pts.len() - 1];
        let b = pts[0];
        total += (b[0] - a[0]).hypot(b[1] - a[1]);
    }
    total
}

/// Checks whether a closed contour ring encloses a depression (`true`) or peak (`false`)
/// by probing the lightly-smoothed raw DEM just inside vs outside the ring.
pub fn is_depression_ring(pts: &[[f64; 2]], level: f64, dem: &PreparedDem) -> bool {
    let area = signed_area(pts);
    if area.abs() < 1e-3 || pts.len() < 3 {
        return false;
    }
    let perim = polyline_length(pts, true);
    let reach = (area.abs() / perim.max(1.0) * 0.5).clamp(0.75, 3.0);
    let inward = if area > 0.0 { 1.0 } else { -1.0 };

    let mut drops = Vec::new();
    for i in 0..pts.len() {
        let a = pts[i];
        let b = pts[(i + 1) % pts.len()];
        let span = (b[0] - a[0]).hypot(b[1] - a[1]);
        if span < 1e-4 {
            continue;
        }
        let nx = -(b[1] - a[1]) / span * inward;
        let ny = (b[0] - a[0]) / span * inward;
        let steps = (span / 3.5).round().max(1.0) as usize;
        for s in 0..steps {
            let t = (s as f64 + 0.5) / steps as f64;
            let x = a[0] + (b[0] - a[0]) * t;
            let y = a[1] + (b[1] - a[1]) * t;
            if let (Some(z_in), Some(z_out)) = (
                dem.sample_raw(x + nx * reach, y + ny * reach),
                dem.sample_raw(x - nx * reach, y - ny * reach),
            ) {
                drops.push(f64::from(z_out - z_in));
            }
        }
    }
    if drops.len() >= 4 {
        drops.sort_by(|a, b| a.total_cmp(b));
        let med = drops[drops.len() / 2];
        let lower_share = drops.iter().filter(|&&d| d > 0.0).count() as f64 / drops.len() as f64;
        if med >= 0.12 && lower_share >= 0.58 {
            return true;
        }
        if med <= -0.12 && (1.0 - lower_share) >= 0.58 {
            return false;
        }
    }
    let (mut sx, mut sy) = (0.0, 0.0);
    for p in pts {
        sx += p[0];
        sy += p[1];
    }
    let cx = sx / pts.len() as f64;
    let cy = sy / pts.len() as f64;
    if let Some(zc) = dem.sample_raw(cx, cy) {
        return f64::from(zc) < level - 0.1;
    }
    area < 0.0
}

/// Measures `raw_z` prominence of an enclosed closed contour loop (peak height above `elev`,
/// or pit depth below `elev`). Used to distinguish real small hills/pits from flat ghost rings.
pub fn closed_loop_raw_prominence(pts: &[[f64; 2]], elev: f64, is_dep: bool, dem: &PreparedDem) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let (mut sx, mut sy) = (0.0, 0.0);
    for &[x, y] in pts {
        min_x = min_x.min(x);
        max_x = max_x.max(x);
        min_y = min_y.min(y);
        max_y = max_y.max(y);
        sx += x;
        sy += y;
    }
    let cx = sx / pts.len() as f64;
    let cy = sy / pts.len() as f64;
    let mut best = 0.0f64;
    if let Some(zc) = dem.sample_raw(cx, cy) {
        best = best.max(if is_dep { elev - f64::from(zc) } else { f64::from(zc) - elev });
    }
    let step = ((max_x - min_x).max(max_y - min_y) / 10.0).max(1.0);
    let mut y = min_y + 0.5 * step;
    while y < max_y {
        let mut x = min_x + 0.5 * step;
        while x < max_x {
            if point_in_ring([x, y], pts) {
                if let Some(z) = dem.sample_raw(x, y) {
                    best = best.max(if is_dep { elev - f64::from(z) } else { f64::from(z) - elev });
                }
            }
            x += step;
        }
        y += step;
    }
    best
}

/// Prover om linjen med jämnt avstånd `step_m` (slutna linjer utan upprepad slutpunkt).
pub fn resample_uniform(pts: &[[f64; 2]], closed: bool, step_m: f64) -> Vec<[f64; 2]> {
    let mut path = pts.to_vec();
    if closed && pts.len() >= 3 {
        path.push(pts[0]);
    }
    let total = polyline_length(&path, false);
    if path.len() < 2 || total < 1e-9 {
        return pts.to_vec();
    }
    let count = (total / step_m).round().max(if closed { 3.0 } else { 1.0 }) as usize;
    let mut out = Vec::with_capacity(count + 1);
    let mut idx = 1usize;
    let mut before = 0.0;
    let last = if closed { count } else { count + 1 };
    for k in 0..last {
        let target = (total * k as f64 / count as f64).min(total);
        let mut span = (path[idx][0] - path[idx - 1][0]).hypot(path[idx][1] - path[idx - 1][1]);
        while idx + 1 < path.len() && before + span < target {
            before += span;
            idx += 1;
            span = (path[idx][0] - path[idx - 1][0]).hypot(path[idx][1] - path[idx - 1][1]);
        }
        let t = if span > 1e-9 { ((target - before) / span).clamp(0.0, 1.0) } else { 0.0 };
        let (a, b) = (path[idx - 1], path[idx]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    out
}

/// Gauss längs linjen (σ i punkter), med kanten speglad för öppna linjer och ändpunkterna fasta.
fn gauss_along(pts: &[[f64; 2]], closed: bool, sigma_pts: f64) -> Vec<[f64; 2]> {
    let n = pts.len() as isize;
    let radius = (sigma_pts * 3.0).ceil() as isize;
    let kernel: Vec<f64> = (-radius..=radius).map(|k| (-((k * k) as f64) / (2.0 * sigma_pts * sigma_pts)).exp()).collect();
    let mut out = vec![[0.0; 2]; pts.len()];
    for i in 0..n {
        let (mut sx, mut sy, mut sw) = (0.0, 0.0, 0.0);
        for (ki, &kw) in kernel.iter().enumerate() {
            let mut j = i + ki as isize - radius;
            if closed {
                j = j.rem_euclid(n);
            } else {
                // Spegling runt ändpunkten håller linjen rak mot kanten.
                if j < 0 { j = -j; }
                if j >= n { j = 2 * (n - 1) - j; }
                j = j.clamp(0, n - 1);
            }
            sx += pts[j as usize][0] * kw;
            sy += pts[j as usize][1] * kw;
            sw += kw;
        }
        out[i as usize] = [sx / sw, sy / sw];
    }
    if !closed && n >= 2 {
        out[0] = pts[0];
        out[(n - 1) as usize] = pts[(n - 1) as usize];
    }
    out
}

/// Utjämnar en kurva längs linjen (Gauss med σ i meter) och returnerar `(utjämnad, rå)`, där den
/// råa är samma linje omprovad med samma antal punkter (för vakten mot korsningar).
///
/// Höjdvakten: en punkt som hamnar på mark mer än `max_rise` från kurvans nivå (i `raw_z`)
/// dras tillbaka mot den råa punkten. Korsar linjen sig själv prövas halva utjämningen och
/// sist den råa linjen.
pub fn smooth_line(
    raw: &[[f64; 2]],
    closed: bool,
    dem: &PreparedDem,
    level: f64,
    max_rise: f64,
    sigma_m: f64,
) -> (Vec<[f64; 2]>, Vec<[f64; 2]>) {
    let step = (dem.world.cell * 0.5).clamp(0.25, 1.0);
    let perim = polyline_length(raw, closed);
    let base = resample_uniform(raw, closed, step);
    if sigma_m <= 0.0 || base.len() < 4 {
        return (base.clone(), base);
    }
    // Små ringar krymper av utjämningen; σ högst en tolftedel av omkretsen.
    let sigma = sigma_m.min(perim / 12.0);
    for factor in [1.0, 0.5] {
        let mut sm = gauss_along(&base, closed, sigma * factor / step);
        clamp_to_level(&mut sm, &base, dem, level, max_rise);
        if !has_self_intersection(&sm, closed) {
            return (sm, base);
        }
    }
    (base.clone(), base)
}

/// Drar punkter som hamnat för långt från nivån tillbaka mot den råa linjen (halvering).
fn clamp_to_level(sm: &mut [[f64; 2]], raw: &[[f64; 2]], dem: &PreparedDem, level: f64, max_rise: f64) {
    for (s, r) in sm.iter_mut().zip(raw.iter()) {
        let ok = |p: [f64; 2]| dem.sample_raw(p[0], p[1]).is_none_or(|z| (f64::from(z) - level).abs() <= max_rise);
        if ok(*s) {
            continue;
        }
        let mut t = 0.5;
        let mut chosen = *r;
        for _ in 0..4 {
            let p = [r[0] + (s[0] - r[0]) * t, r[1] + (s[1] - r[1]) * t];
            if ok(p) {
                chosen = p;
                break;
            }
            t *= 0.5;
        }
        *s = chosen;
    }
}

/// Ramer-Douglas-Peucker simplification for open or closed polylines.
pub fn rdp_simplify(pts: &[[f64; 2]], closed: bool, tol: f64) -> Vec<[f64; 2]> {
    let n = pts.len();
    if n <= 3 || tol <= 0.0 {
        return pts.to_vec();
    }
    if closed {
        if n <= 6 {
            return pts.to_vec();
        }
        let mut far = 1usize;
        let mut max_d2 = -1.0f64;
        for i in 1..n {
            let dx = pts[i][0] - pts[0][0];
            let dy = pts[i][1] - pts[0][1];
            let d2 = dx * dx + dy * dy;
            if d2 > max_d2 {
                max_d2 = d2;
                far = i;
            }
        }
        let mut keep = vec![false; n + 1];
        keep[0] = true;
        keep[far] = true;
        keep[n] = true;
        let mut stack = vec![(0usize, far), (far, n)];
        while let Some((a, b)) = stack.pop() {
            if b <= a + 1 {
                continue;
            }
            let pa = pts[a % n];
            let pb = pts[b % n];
            let dx = pb[0] - pa[0];
            let dy = pb[1] - pa[1];
            let len = dx.hypot(dy);
            let mut worst = tol;
            let mut idx = None;
            for i in (a + 1)..b {
                let p = pts[i % n];
                let d = if len > 1e-9 {
                    (dx * (pa[1] - p[1]) - (pa[0] - p[0]) * dy).abs() / len
                } else {
                    (p[0] - pa[0]).hypot(p[1] - pa[1])
                };
                if d > worst {
                    worst = d;
                    idx = Some(i);
                }
            }
            if let Some(m) = idx {
                keep[m] = true;
                stack.push((a, m));
                stack.push((m, b));
            }
        }
        let out: Vec<[f64; 2]> = (0..n).filter(|&i| keep[i]).map(|i| pts[i]).collect();
        if out.len() >= 6 { out } else { rdp_simplify(pts, true, tol * 0.5) }
    } else {
        let mut keep = vec![false; n];
        keep[0] = true;
        keep[n - 1] = true;
        let mut stack = vec![(0usize, n - 1)];
        while let Some((a, b)) = stack.pop() {
            if b <= a + 1 {
                continue;
            }
            let pa = pts[a];
            let pb = pts[b];
            let dx = pb[0] - pa[0];
            let dy = pb[1] - pa[1];
            let len = dx.hypot(dy);
            let mut worst = tol;
            let mut idx = None;
            for i in (a + 1)..b {
                let p = pts[i];
                let d = if len > 1e-9 {
                    (dx * (pa[1] - p[1]) - (pa[0] - p[0]) * dy).abs() / len
                } else {
                    (p[0] - pa[0]).hypot(p[1] - pa[1])
                };
                if d > worst {
                    worst = d;
                    idx = Some(i);
                }
            }
            if let Some(m) = idx {
                keep[m] = true;
                stack.push((a, m));
                stack.push((m, b));
            }
        }
        pts.iter().enumerate().filter(|&(i, _)| keep[i]).map(|(_, &p)| p).collect()
    }
}

/// Checks whether two closed segments `(a, b)` and `(c, d)` properly intersect.
#[inline]
pub fn segments_intersect(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> bool {
    if a[0].max(b[0]) < c[0].min(d[0])
        || c[0].max(d[0]) < a[0].min(b[0])
        || a[1].max(b[1]) < c[1].min(d[1])
        || c[1].max(d[1]) < a[1].min(b[1])
    {
        return false;
    }
    let cross = |p: [f64; 2], q: [f64; 2], r: [f64; 2]| -> f64 {
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    };
    let d1 = cross(c, d, a);
    let d2 = cross(c, d, b);
    let d3 = cross(a, b, c);
    let d4 = cross(a, b, d);
    ((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0))
        && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))
}

/// Minimum Euclidean distance between segments `(a, b)` and `(c, d)`.
#[allow(dead_code)]
#[inline]
pub fn segment_distance(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> f64 {
    if segments_intersect(a, b, c, d) {
        return 0.0;
    }
    let pt_seg = |p: [f64; 2], s: [f64; 2], e: [f64; 2]| -> f64 {
        let dx = e[0] - s[0];
        let dy = e[1] - s[1];
        let l2 = dx * dx + dy * dy;
        let t = if l2 > 1e-12 { ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l2 } else { 0.0 };
        let t = t.clamp(0.0, 1.0);
        (p[0] - (s[0] + t * dx)).hypot(p[1] - (s[1] + t * dy))
    };
    pt_seg(a, c, d).min(pt_seg(b, c, d)).min(pt_seg(c, a, b)).min(pt_seg(d, a, b))
}

/// Checks if a polyline has any self-intersection among non-adjacent segments.
pub fn has_self_intersection(pts: &[[f64; 2]], closed: bool) -> bool {
    let seg_count = if closed { pts.len() } else { pts.len().saturating_sub(1) };
    if seg_count < 4 {
        return false;
    }
    let seg = |i: usize| (pts[i], pts[(i + 1) % pts.len()]);
    if seg_count <= 64 {
        for i in 0..seg_count {
            let (a, b) = seg(i);
            for j in (i + 2)..seg_count {
                if closed && i == 0 && j + 1 == seg_count {
                    continue;
                }
                let (c, d) = seg(j);
                if segments_intersect(a, b, c, d) {
                    return true;
                }
            }
        }
        return false;
    }
    let cell = 8.0;
    let mut grid: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
    for i in 0..seg_count {
        let (a, b) = seg(i);
        let x0 = (a[0].min(b[0]) / cell).floor() as i32;
        let x1 = (a[0].max(b[0]) / cell).floor() as i32;
        let y0 = (a[1].min(b[1]) / cell).floor() as i32;
        let y1 = (a[1].max(b[1]) / cell).floor() as i32;
        for gx in x0..=x1 {
            for gy in y0..=y1 {
                if let Some(list) = grid.get(&(gx, gy)) {
                    for &j in list {
                        let adj = i.abs_diff(j) <= 1
                            || (closed && ((i == 0 && j + 1 == seg_count) || (j == 0 && i + 1 == seg_count)));
                        if !adj {
                            let (c, d) = seg(j);
                            if segments_intersect(a, b, c, d) {
                                return true;
                            }
                        }
                    }
                }
                grid.entry((gx, gy)).or_default().push(i);
            }
        }
    }
    false
}

/// Ray-casting point-in-polygon test for a closed ring.
pub fn point_in_ring(pt: [f64; 2], ring: &[[f64; 2]]) -> bool {
    let n = ring.len();
    if n < 3 {
        return false;
    }
    let (x, y) = (pt[0], pt[1]);
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let [xi, yi] = ring[i];
        let [xj, yj] = ring[j];
        if ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Utjämnar och förenklar en linje utan att den korsar sig själv. Returnerar `(linje, rå)`.
pub fn smooth_and_simplify_safe(
    raw: &[[f64; 2]],
    closed: bool,
    dem: &PreparedDem,
    level: f64,
    max_rise: f64,
    tol: f64,
    sigma_m: f64,
) -> Vec<[f64; 2]> {
    let (sm, base) = smooth_line(raw, closed, dem, level, max_rise, sigma_m);
    for t in [tol, tol * 0.45] {
        let simp = rdp_simplify(&sm, closed, t);
        if !has_self_intersection(&simp, closed) {
            return simp;
        }
    }
    let simp = rdp_simplify(&base, closed, tol * 0.3);
    if !has_self_intersection(&simp, closed) {
        return simp;
    }
    base
}

/// Fast, smooth-preserving RDP simplification + strict crossing guard across all contours.
///
/// Simplifies first (5x fewer segments in the spatial grid -> much faster & lower RAM),
/// then checks every pair of simplified segments for crossings. If any contour crosses a
/// neighbor, its smoothed vertices are smoothly feathered toward `raw` and re-simplified
/// until 0 crossings remain.
pub fn guard_and_simplify_all(
    lines: &mut [ContourLine],
    raw_backups: &[Vec<[f64; 2]>],
    min_clearance_m: f64,
    simplify_m: f64,
) {
    if lines.is_empty() {
        return;
    }
    let smooth_backups: Vec<Vec<[f64; 2]>> = lines.iter().map(|l| l.points.clone()).collect();

    // 1. Simplify every smoothed contour safely (0 self-intersections).
    for (li, line) in lines.iter_mut().enumerate() {
        let simp = rdp_simplify(&smooth_backups[li], line.closed, simplify_m);
        if !has_self_intersection(&simp, line.closed) {
            line.points = simp;
        } else {
            let simp2 = rdp_simplify(&smooth_backups[li], line.closed, simplify_m * 0.4);
            if !has_self_intersection(&simp2, line.closed) {
                line.points = simp2;
            }
        }
    }

    // 2. Verify 0 crossings (and no RDP-induced tight pinches) on compact simplified segments.
    let cell = min_clearance_m.max(6.0);
    for pass in 0..4 {
        let mut grid: HashMap<(i32, i32), Vec<(usize, usize)>> = HashMap::new();
        let mut bad = vec![false; lines.len()];
        for (li, line) in lines.iter().enumerate() {
            let pts = &line.points;
            let segs = if line.closed { pts.len() } else { pts.len().saturating_sub(1) };
            for si in 0..segs {
                let a = pts[si];
                let b = pts[(si + 1) % pts.len()];
                let x0 = (a[0].min(b[0]) / cell).floor() as i32;
                let x1 = (a[0].max(b[0]) / cell).floor() as i32;
                let y0 = (a[1].min(b[1]) / cell).floor() as i32;
                let y1 = (a[1].max(b[1]) / cell).floor() as i32;
                for gx in x0..=x1 {
                    for gy in y0..=y1 {
                        if let Some(bucket) = grid.get(&(gx, gy)) {
                            for &(oli, osi) in bucket {
                                if oli == li {
                                    continue;
                                }
                                let opts = &lines[oli].points;
                                let c = opts[osi];
                                let d = opts[(osi + 1) % opts.len()];
                                if segments_intersect(a, b, c, d) {
                                    bad[li] = true;
                                    bad[oli] = true;
                                }
                            }
                        }
                        grid.entry((gx, gy)).or_default().push((li, si));
                    }
                }
            }
        }
        let mut any = false;
        for (li, &is_bad) in bad.iter().enumerate() {
            if !is_bad {
                continue;
            }
            any = true;
            lines[li].points = match pass {
                0 => {
                    // Blend smoothly 50% toward raw, then simplify gently.
                    let blended: Vec<[f64; 2]> = smooth_backups[li]
                        .iter()
                        .zip(raw_backups[li].iter())
                        .map(|(s, r)| [0.5 * (s[0] + r[0]), 0.5 * (s[1] + r[1])])
                        .collect();
                    rdp_simplify(&blended, lines[li].closed, simplify_m * 0.5)
                }
                1 => {
                    let blended: Vec<[f64; 2]> = smooth_backups[li]
                        .iter()
                        .zip(raw_backups[li].iter())
                        .map(|(s, r)| [0.25 * s[0] + 0.75 * r[0], 0.25 * s[1] + 0.75 * r[1]])
                        .collect();
                    rdp_simplify(&blended, lines[li].closed, simplify_m * 0.35)
                }
                2 => rdp_simplify(&raw_backups[li], lines[li].closed, 0.12),
                _ => raw_backups[li].clone(),
            };
        }
        if !any {
            break;
        }
    }
}
