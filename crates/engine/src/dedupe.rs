use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::Connection;

use crate::error::EngineResult;
use crate::hasher::{hamming_distance_hex, is_valid_phash};
use crate::models::{
    DuplicateCluster, DuplicateGroupsReport, PhotoFlag, PhotoRecord, PhotoStatus,
    QuarantineComparisonGroup, QuarantineGroupsReport,
};
use crate::search::load_all_photos;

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

    // 1. Exact SHA-256 duplicate clusters
    let mut by_sha: BTreeMap<String, Vec<PhotoRecord>> = BTreeMap::new();
    for p in &active {
        by_sha.entry(p.sha256.clone()).or_default().push(p.clone());
    }

    let mut exact_clusters = Vec::new();
    let mut total_exact_extras = 0u64;
    let mut exact_idx = 0usize;

    for (sha, group) in &by_sha {
        if group.len() > 1 {
            exact_idx += 1;
            total_exact_extras += (group.len() - 1) as u64;
            exact_clusters.push(DuplicateCluster {
                cluster_id: format!("exact-{exact_idx}"),
                kind: "exact".to_string(),
                match_key: sha.clone(),
                max_hamming_distance: 0,
                recommended_keep_id: pick_recommended_keep(group),
                photos: group.clone(),
            });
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
    let mut near_idx = 0usize;
    for indices in components.values() {
        if indices.len() < 2 {
            continue;
        }
        near_idx += 1;
        let idx_set: HashSet<usize> = indices.iter().copied().collect();
        let max_d = max_dist_by_pair
            .iter()
            .filter(|((a, b), _)| idx_set.contains(a) && idx_set.contains(b))
            .map(|(_, &d)| d)
            .max()
            .unwrap_or(0);

        let photos: Vec<PhotoRecord> = indices.iter().map(|&i| reps[i].clone()).collect();
        let match_key = photos.first().map(|p| p.phash.clone()).unwrap_or_default();
        near_clusters.push(DuplicateCluster {
            cluster_id: format!("near-{near_idx}"),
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
