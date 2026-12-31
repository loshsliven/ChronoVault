use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{params, Connection};

use crate::error::{EngineResult, IpcError};
use crate::hasher::{hamming_distance_hex, is_valid_phash};
use crate::models::{
    DuplicateCluster, DuplicateGroupsReport, PhotoFlag, PhotoRecord, PhotoStatus,
    QuarantineComparisonGroup, QuarantineGroupsReport,
};
use crate::search::load_all_photos;

fn ensure_ignored_pairs_table(conn: &Connection) -> EngineResult<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS ignored_duplicate_pairs (
            key_a TEXT NOT NULL,
            key_b TEXT NOT NULL,
            kind TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (key_a, key_b, kind)
        );",
    )?;
    Ok(())
}

fn canonical_pair(a: &str, b: &str) -> (String, String) {
    if a <= b {
        (a.to_string(), b.to_string())
    } else {
        (b.to_string(), a.to_string())
    }
}

fn load_ignored_pairs(conn: &Connection, kind: &str) -> HashSet<(String, String)> {
    let mut set = HashSet::new();
    let Ok(mut stmt) = conn.prepare(
        "SELECT key_a, key_b FROM ignored_duplicate_pairs WHERE kind = ?1",
    ) else {
        return set;
    };
    if let Ok(rows) = stmt.query_map(params![kind], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    }) {
        for row in rows.flatten() {
            set.insert(row);
        }
    }
    set
}

pub fn dismiss_duplicate_group(
    conn: &Connection,
    photo_ids: &[i64],
    kind: &str,
    read_only: bool,
) -> EngineResult<u64> {
    if read_only {
        return Err(IpcError::read_only("Vault is mounted read-only."));
    }
    if photo_ids.len() < 2 {
        return Ok(0);
    }
    ensure_ignored_pairs_table(conn)?;
    let norm_kind = if kind == "exact" { "exact" } else { "near" };
    let mut keys: Vec<String> = Vec::with_capacity(photo_ids.len());
    let mut stmt = conn.prepare(
        "SELECT sha256, rel_path FROM photos WHERE id = ?1",
    )?;
    for &id in photo_ids {
        if let Ok((sha, rel)) = stmt.query_row(params![id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        }) {
            let k = if norm_kind == "exact" { rel } else { sha };
            if !k.is_empty() {
                keys.push(k);
            }
        }
    }
    let now = chrono::Utc::now().to_rfc3339();
    let mut inserted = 0u64;
    let mut ins = conn.prepare(
        "INSERT OR IGNORE INTO ignored_duplicate_pairs (key_a, key_b, kind, created_at) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for i in 0..keys.len() {
        for j in (i + 1)..keys.len() {
            if keys[i] == keys[j] {
                continue;
            }
            let (ka, kb) = canonical_pair(&keys[i], &keys[j]);
            let changed = ins.execute(params![ka, kb, norm_kind, now])?;
            inserted += changed as u64;
        }
    }
    Ok(inserted)
}

pub fn count_ignored_duplicate_pairs(conn: &Connection) -> EngineResult<u64> {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM ignored_duplicate_pairs",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    Ok(count.max(0) as u64)
}

pub fn reset_ignored_duplicate_pairs(conn: &Connection, read_only: bool) -> EngineResult<u64> {
    if read_only {
        return Err(IpcError::read_only("Vault is mounted read-only."));
    }
    ensure_ignored_pairs_table(conn)?;
    let deleted = conn.execute("DELETE FROM ignored_duplicate_pairs", [])?;
    Ok(deleted as u64)
}

fn pick_recommended_keep(photos: &[PhotoRecord]) -> i64 {
    photos
        .iter()
        .max_by_key(|p| {
            let not_blurry: u8 = if p.is_blurry { 0 } else { 1 };
            let sharpness_score = (p.sharpness.unwrap_or(0.0).max(0.0) * 100.0) as u64;
            let pixels = p.width.unwrap_or(0) as u64 * p.height.unwrap_or(0) as u64;
            (not_blurry, sharpness_score, pixels, p.size_bytes, std::cmp::Reverse(p.id))
        })
        .map(|p| p.id)
        .unwrap_or(0)
}

pub fn find_duplicates(
    conn: &Connection,
    phash_threshold: u32,
) -> EngineResult<DuplicateGroupsReport> {
    let active: Vec<PhotoRecord> = load_all_photos(conn)?
        .into_iter()
        .filter(|p| p.status == PhotoStatus::Active && p.flag != PhotoFlag::Reject)
        .collect();

    let ignored_exact = load_ignored_pairs(conn, "exact");
    let ignored_near = load_ignored_pairs(conn, "near");

    // 1. Exact SHA-256 duplicate clusters (respecting dismissed exact pairs)
    let mut by_sha: BTreeMap<String, Vec<PhotoRecord>> = BTreeMap::new();
    for p in &active {
        by_sha.entry(p.sha256.clone()).or_default().push(p.clone());
    }

    let mut exact_clusters = Vec::new();
    let mut total_exact_extras = 0u64;

    for (sha, group) in &by_sha {
        if group.len() > 1 {
            // Filter out pairs explicitly dismissed as intentional copies
            let m = group.len();
            let mut ep: Vec<usize> = (0..m).collect();
            fn efind(p: &mut [usize], mut i: usize) -> usize {
                while p[i] != i {
                    p[i] = p[p[i]];
                    i = p[i];
                }
                i
            }
            for i in 0..m {
                for j in (i + 1)..m {
                    let pair = canonical_pair(&group[i].rel_path, &group[j].rel_path);
                    if !ignored_exact.contains(&pair) {
                        let ra = efind(&mut ep, i);
                        let rb = efind(&mut ep, j);
                        if ra != rb {
                            ep[rb] = ra;
                        }
                    }
                }
            }
            let mut comps: BTreeMap<usize, Vec<PhotoRecord>> = BTreeMap::new();
            for i in 0..m {
                let r = efind(&mut ep, i);
                comps.entry(r).or_default().push(group[i].clone());
            }
            for sub in comps.into_values() {
                if sub.len() > 1 {
                    total_exact_extras += (sub.len() - 1) as u64;
                    let min_id = sub.iter().map(|p| p.id).min().unwrap_or(0);
                    let stable_key = &sha[..sha.len().min(12)];
                    exact_clusters.push(DuplicateCluster {
                        cluster_id: format!("exact-{stable_key}-{min_id}"),
                        kind: "exact".to_string(),
                        match_key: sha.clone(),
                        max_hamming_distance: 0,
                        recommended_keep_id: pick_recommended_keep(&sub),
                        photos: sub,
                    });
                }
            }
        }
    }

    // 2. Perceptual pHash near-match clusters (one representative per unique SHA-256)
    let reps: Vec<&PhotoRecord> = by_sha
        .values()
        .filter_map(|group| group.first())
        .filter(|p| is_valid_phash(&p.phash))
        .collect();

    // Union-Find for transitive near-duplicate clustering
    let n = reps.len();
    let mut parent: Vec<usize> = (0..n).collect();
    fn find(parent: &mut [usize], mut i: usize) -> usize {
        while parent[i] != i {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        i
    }
    fn union(parent: &mut [usize], a: usize, b: usize) {
        let ra = find(parent, a);
        let rb = find(parent, b);
        if ra != rb {
            parent[rb] = ra;
        }
    }

    let mut max_dist_by_pair: HashMap<(usize, usize), u32> = HashMap::new();
    let mut total_near_pairs = 0u64;

    for i in 0..n {
        for j in (i + 1)..n {
            if let Some(dist) = hamming_distance_hex(&reps[i].phash, &reps[j].phash) {
                if dist <= phash_threshold {
                    let pair = canonical_pair(&reps[i].sha256, &reps[j].sha256);
                    if ignored_near.contains(&pair) {
                        continue;
                    }
                    union(&mut parent, i, j);
                    max_dist_by_pair.insert((i, j), dist);
                    total_near_pairs += 1;
                }
            }
        }
    }

    let mut components: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in 0..n {
        let root = find(&mut parent, i);
        components.entry(root).or_default().push(i);
    }

    let mut near_clusters = Vec::new();
    for indices in components.values() {
        if indices.len() < 2 {
            continue;
        }
        let idx_set: HashSet<usize> = indices.iter().copied().collect();
        let max_d = max_dist_by_pair
            .iter()
            .filter(|((a, b), _)| idx_set.contains(a) && idx_set.contains(b))
            .map(|(_, &d)| d)
            .max()
            .unwrap_or(0);

        let photos: Vec<PhotoRecord> = indices.iter().map(|&i| reps[i].clone()).collect();
        let min_id = photos.iter().map(|p| p.id).min().unwrap_or(0);
        let match_key = photos.first().map(|p| p.phash.clone()).unwrap_or_default();
        near_clusters.push(DuplicateCluster {
            cluster_id: format!("near-{min_id}"),
            kind: "near".to_string(),
            match_key,
            max_hamming_distance: max_d,
            recommended_keep_id: pick_recommended_keep(&photos),
            photos,
        });
    }

    Ok(DuplicateGroupsReport {
        phash_threshold,
        exact_clusters,
        near_clusters,
        total_exact_extras,
        total_near_pairs,
    })
}

/// Pairs every quarantined photo against its closest active "Kept Original" photo
/// (exact SHA-256 first, then perceptual pHash within `phash_threshold`), grouping
/// duplicates under their shared kept original for burst-stack comparison in Quarantine.
pub fn get_quarantine_groups(
    conn: &Connection,
    phash_threshold: u32,
) -> EngineResult<QuarantineGroupsReport> {
    let all = load_all_photos(conn)?;
    let active: Vec<PhotoRecord> = all
        .iter()
        .filter(|p| p.status == PhotoStatus::Active)
        .cloned()
        .collect();
    let quarantined: Vec<PhotoRecord> = all
        .into_iter()
        .filter(|p| p.status == PhotoStatus::Quarantined)
        .collect();

    // Index active photos by SHA-256, keeping the best/lowest-id representative per hash.
    let mut active_by_sha: HashMap<&str, &PhotoRecord> = HashMap::new();
    for a in &active {
        active_by_sha
            .entry(a.sha256.as_str())
            .and_modify(|existing| {
                let keep_id = pick_recommended_keep(&[(*existing).clone(), a.clone()]);
                if keep_id == a.id {
                    *existing = a;
                }
            })
            .or_insert(a);
    }

    let mut grouped: BTreeMap<i64, (PhotoRecord, bool, Vec<PhotoRecord>)> = BTreeMap::new();
    let mut unmatched: Vec<PhotoRecord> = Vec::new();

    for q in quarantined {
        if let Some(&orig) = active_by_sha.get(q.sha256.as_str()) {
            let entry = grouped
                .entry(orig.id)
                .or_insert_with(|| (orig.clone(), false, Vec::new()));
            entry.1 = true;
            entry.2.push(q);
            continue;
        }

        if is_valid_phash(&q.phash) {
            let best_near = active
                .iter()
                .filter(|a| is_valid_phash(&a.phash))
                .filter_map(|a| {
                    hamming_distance_hex(&q.phash, &a.phash)
                        .filter(|&d| d <= phash_threshold)
                        .map(|d| (d, std::cmp::Reverse(a.id), a))
                })
                .min_by_key(|(d, rev_id, _)| (*d, *rev_id))
                .map(|(_, _, a)| a);

            if let Some(orig) = best_near {
                let entry = grouped
                    .entry(orig.id)
                    .or_insert_with(|| (orig.clone(), false, Vec::new()));
                entry.2.push(q);
                continue;
            }
        }

        unmatched.push(q);
    }

    let mut groups = Vec::with_capacity(grouped.len());
    for (idx, (orig_id, (kept_original, has_exact, duplicates))) in grouped.into_iter().enumerate() {
        groups.push(QuarantineComparisonGroup {
            group_id: format!("qgrp-{}-{}", idx + 1, orig_id),
            kind: if has_exact {
                "exact".to_string()
            } else {
                "near".to_string()
            },
            kept_original,
            duplicates,
        });
    }

    Ok(QuarantineGroupsReport {
        phash_threshold,
        groups,
        unmatched,
    })
}
