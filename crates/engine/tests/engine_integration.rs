use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use chronovault_engine::hasher::compute_sha256;
use chronovault_engine::models::{
    AutoCategory, ColorLabel, DateFolderLayout, ExportLayout, ExportRequest, ImportMode,
    OrganizePattern, OrganizeRequest, PhotoFlag, PhotoStatus, RuleActions, RuleCondition,
    RuleConditions, RuleConfigFile, RuleDefinition, SearchQuery, SortMode, SortOrder, TagMatchMode,
};
use chronovault_engine::paths::{assert_relative_path, sanitize_windows_rel_path};
use chronovault_engine::VaultEngine;
use image::{ImageBuffer, Rgb};
use tempfile::TempDir;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("tests")
        .join("fixtures")
}

fn rules_example_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("config")
        .join("rules.example.json")
}

fn copy_dir_all(src: &Path, dst: &Path) {
    fs::create_dir_all(dst).unwrap();
    for entry in fs::read_dir(src).unwrap() {
        let entry = entry.unwrap();
        let ty = entry.file_type().unwrap();
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &to);
        } else {
            fs::copy(entry.path(), &to).unwrap();
        }
    }
}

fn setup_temp_vault() -> TempDir {
    let tmp = TempDir::new().unwrap();
    copy_dir_all(&fixtures_dir().join("inbox"), &tmp.path().join("inbox"));
    fs::create_dir_all(tmp.path().join("vault")).unwrap();
    fs::copy(
        rules_example_path(),
        tmp.path().join("vault").join("rules.json"),
    )
    .unwrap();
    tmp
}

fn write_test_jpeg(path: &Path, r_base: u8, g_base: u8, b_base: u8) {
    let buf = ImageBuffer::from_fn(48, 48, |x, y| {
        Rgb([
            r_base.wrapping_add((x * 3) as u8),
            g_base.wrapping_add((y * 3) as u8),
            b_base.wrapping_add(((x + y) * 2) as u8),
        ])
    });
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    buf.save(path).unwrap();
}

#[test]
fn mount_scan_and_relative_paths_invariant() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    let status = engine.status().unwrap();
    assert!(status.portable);
    assert!(!status.read_only);
    assert!(tmp.path().join("vault.marker").exists());
    assert!(tmp.path().join("vault").join("catalog.sqlite").exists());

    let summary = engine.scan(false).unwrap();
    assert_eq!(summary.scanned_files, 6);
    assert_eq!(summary.added, 6);
    assert_eq!(summary.corrupt_count, 1);
    assert!(!summary.warnings.is_empty());

    // Confirm all catalog paths are strictly relative with forward slashes.
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(all.total, 6);
    for p in &all.items {
        assert_relative_path(&p.rel_path).unwrap();
    }

    // Incremental scan skips unchanged items cleanly.
    let inc = engine.scan(true).unwrap();
    assert_eq!(inc.skipped_unchanged, 6);
    assert_eq!(inc.added, 0);
}

#[test]
fn boolean_tags_fts_and_opt_in_xmp() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01.jpg")
        .unwrap()
        .id;
    let note_id = all
        .items
        .iter()
        .find(|p| p.file_name == "untagged_note.png")
        .unwrap()
        .id;

    // sync_xmp = false must NOT create an .xmp sidecar.
    let r1 = engine
        .set_photo_tags(
            &[beach_id],
            &["Vacation".into(), "2026".into(), "Favorites".into()],
            &[],
            false,
        )
        .unwrap();
    assert_eq!(r1.xmp_written, 0);
    assert!(!tmp.path().join("inbox").join("beach_01.xmp").exists());

    // sync_xmp = true writes the sidecar.
    let r2 = engine
        .set_photo_tags(&[beach_id], &["Coastal".into()], &[], true)
        .unwrap();
    assert_eq!(r2.xmp_written, 1);
    assert!(tmp.path().join("inbox").join("beach_01.xmp").exists());

    // AND tag search
    let and_res = engine
        .search_photos(&SearchQuery {
            include_tags: vec!["Vacation".into(), "Favorites".into()],
            include_tags_mode: TagMatchMode::And,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(and_res.total, 1);
    assert_eq!(and_res.items[0].id, beach_id);

    // Inline boolean negation query
    let inline = engine
        .search_photos(&SearchQuery {
            text: Some("tag:Vacation -folder:Archive".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(inline.total, 1);

    // Untagged triage view includes untagged_note.png
    let untagged = engine
        .search_photos(&SearchQuery {
            untagged_only: true,
            ..Default::default()
        })
        .unwrap();
    assert!(untagged.items.iter().any(|p| p.id == note_id));
}

#[test]
fn dry_run_matches_golden_fixture_and_round_trips_apply_undo() {
    let tmp = setup_temp_vault();
    let receipt_path = tmp.path().join("inbox").join("receipt_2026_01.jpg");
    let before_sha = compute_sha256(&receipt_path).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let dry = engine.run_dry_run(SortMode::Hybrid, None).unwrap();
    assert!(dry.dry_run);
    let golden_raw = fs::read_to_string(fixtures_dir().join("expected_dry_run.json")).unwrap();
    let golden: serde_json::Value = serde_json::from_str(&golden_raw).unwrap();
    let exp_moves = golden["expectedMoves"].as_array().unwrap();

    assert_eq!(dry.moves.len(), exp_moves.len());
    assert_eq!(
        dry.moves[0].from_rel_path,
        exp_moves[0]["fromRelPath"].as_str().unwrap()
    );
    assert_eq!(
        dry.moves[0].to_rel_path,
        exp_moves[0]["toRelPath"].as_str().unwrap()
    );
    assert!(!dry.moves[0].collision_resolved);
    assert_eq!(dry.conflicts.len(), 0);

    // Source file must be untouched and identical after dry-run.
    assert!(receipt_path.exists());
    assert_eq!(compute_sha256(&receipt_path).unwrap(), before_sha);

    // JSON & CSV audit logs must exist under vault/logs/
    let json_log = tmp.path().join(dry.audit_json_path.as_ref().unwrap());
    let csv_log = tmp.path().join(dry.audit_csv_path.as_ref().unwrap());
    assert!(json_log.exists());
    assert!(csv_log.exists());

    // Apply moves and verify destination + tags
    let applied = engine.apply_sort_plan(&dry.run_id, true).unwrap();
    assert!(!applied.rolled_back);
    assert_eq!(applied.moved_count, 1);
    assert_eq!(applied.tagged_count, 3);
    assert!(!receipt_path.exists());
    let moved_abs = tmp
        .path()
        .join("Photos/2026/01/Receipts/receipt_2026_01.jpg");
    assert!(moved_abs.exists());
    assert_eq!(compute_sha256(&moved_abs).unwrap(), before_sha);

    // Undo restores file and removes rule-assigned tags
    let undone = engine.undo_last_run(&applied.run_id).unwrap();
    assert_eq!(undone.reverted_count, 1);
    assert!(receipt_path.exists());
    assert!(!moved_abs.exists());
    let after = engine
        .search_photos(&SearchQuery {
            text: Some("receipt_2026_01".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(after.items[0].rel_path, "inbox/receipt_2026_01.jpg");
    assert!(after.items[0].tags.is_empty());
}

#[test]
fn case_insensitive_collision_and_windows_sanitization() {
    let tmp = TempDir::new().unwrap();
    write_test_jpeg(&tmp.path().join("Photos/2026/01/Receipts/receipt_2026_01.JPG"), 10, 20, 30);
    write_test_jpeg(&tmp.path().join("inbox/receipt_2026_01.jpg"), 80, 90, 100);
    fs::create_dir_all(tmp.path().join("vault")).unwrap();
    fs::copy(rules_example_path(), tmp.path().join("vault/rules.json")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let dry = engine.run_dry_run(SortMode::Hybrid, None).unwrap();
    let mv = dry
        .moves
        .iter()
        .find(|m| m.from_rel_path == "inbox/receipt_2026_01.jpg")
        .expect("should plan collision-safe move");
    assert!(mv.collision_resolved);
    assert_ne!(
        mv.to_rel_path.to_lowercase(),
        "photos/2026/01/receipts/receipt_2026_01.jpg"
    );

    let sanitized = sanitize_windows_rel_path("Photos/CON/bad:name?.jpg. ");
    assert_eq!(sanitized, "Photos/_CON/bad_name_.jpg");
}

#[test]
fn atomic_rollback_on_mid_batch_failure() {
    let tmp = TempDir::new().unwrap();
    write_test_jpeg(&tmp.path().join("inbox/receipt_a_2026_01.jpg"), 10, 30, 50);
    write_test_jpeg(&tmp.path().join("inbox/receipt_b_2026_01.jpg"), 20, 40, 60);
    fs::create_dir_all(tmp.path().join("vault")).unwrap();
    fs::copy(rules_example_path(), tmp.path().join("vault/rules.json")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let dry = engine.run_dry_run(SortMode::Move, None).unwrap();
    assert_eq!(dry.moves.len(), 2);

    // Delete the second source file after dry-run to trigger mid-batch failure.
    let second_abs = tmp.path().join(&dry.moves[1].from_rel_path);
    let first_abs = tmp.path().join(&dry.moves[0].from_rel_path);
    fs::remove_file(&second_abs).unwrap();

    let res = engine.apply_sort_plan(&dry.run_id, true).unwrap();
    assert!(res.rolled_back);
    assert_eq!(res.moved_count, 0);
    assert!(!res.conflicts.is_empty());
    // First move must have been rolled back!
    assert!(first_abs.exists());
}

#[test]
fn dedupe_exact_and_near_plus_quarantine_and_undo() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let report = engine.find_duplicates(10).unwrap();
    assert_eq!(report.exact_clusters.len(), 1);
    assert_eq!(report.exact_clusters[0].photos.len(), 2);
    assert_eq!(report.total_exact_extras, 1);
    assert!(
        !report.near_clusters.is_empty(),
        "expected near-match phash cluster for beach_01 and beach_01_near"
    );

    let keep_id = report.exact_clusters[0].recommended_keep_id;
    let extra_id = report.exact_clusters[0]
        .photos
        .iter()
        .find(|p| p.id != keep_id)
        .unwrap()
        .id;

    let q_res = engine
        .quarantine_photos(&[extra_id], "exact_duplicate")
        .unwrap();
    assert_eq!(q_res.moved_count, 1);

    let quarantined = engine
        .search_photos(&SearchQuery {
            status: Some(PhotoStatus::Quarantined),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(quarantined.total, 1);
    assert!(quarantined.items[0]
        .rel_path
        .starts_with("_Duplicates_Quarantine/"));

    // Undo quarantine restores photo to active inbox
    let undone = engine.undo_last_run(&q_res.run_id).unwrap();
    assert_eq!(undone.reverted_count, 1);
    let q_after = engine
        .search_photos(&SearchQuery {
            status: Some(PhotoStatus::Quarantined),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(q_after.total, 0);
}

#[test]
fn portable_remount_across_changed_drive_root() {
    let tmp_e = setup_temp_vault();
    {
        let engine = VaultEngine::mount(tmp_e.path(), true).unwrap();
        engine.scan(false).unwrap();
        let all = engine.search_photos(&SearchQuery::default()).unwrap();
        let id = all.items[0].id;
        engine
            .set_photo_tags(&[id], &["PortableTest".into()], &[], false)
            .unwrap();
    }

    // Simulate moving USB stick from E:\ to Z:\
    let tmp_z = TempDir::new().unwrap();
    copy_dir_all(tmp_e.path(), tmp_z.path());

    let engine_z = VaultEngine::mount(tmp_z.path(), true).unwrap();
    let res = engine_z
        .search_photos(&SearchQuery {
            include_tags: vec!["PortableTest".into()],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(res.total, 1);
    assert_relative_path(&res.items[0].rel_path).unwrap();
}

#[test]
fn cli_dry_run_smoke_test() {
    let tmp = setup_temp_vault();
    let bin = env!("CARGO_BIN_EXE_chronovault");

    let scan_out = Command::new(bin)
        .args(["--vault", tmp.path().to_str().unwrap(), "scan"])
        .output()
        .unwrap();
    assert!(scan_out.status.success(), "scan failed: {:?}", scan_out);

    let dry_out = Command::new(bin)
        .args([
            "--vault",
            tmp.path().to_str().unwrap(),
            "dry-run",
            "--mode",
            "hybrid",
        ])
        .output()
        .unwrap();
    assert!(dry_out.status.success(), "dry-run failed: {:?}", dry_out);

    let parsed: serde_json::Value = serde_json::from_slice(&dry_out.stdout).unwrap();
    assert_eq!(parsed["dryRun"], true);
    assert_eq!(parsed["moves"].as_array().unwrap().len(), 1);
    assert!(tmp.path().join("inbox/receipt_2026_01.jpg").exists());
}

#[test]
fn curation_flags_stars_colors_and_visual_filtering() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let p_beach = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01.jpg")
        .unwrap()
        .id;
    let p_near = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01_near.jpg")
        .unwrap()
        .id;
    let p_note = all
        .items
        .iter()
        .find(|p| p.file_name == "untagged_note.png")
        .unwrap()
        .id;

    engine
        .set_photo_curation(
            &[p_beach],
            Some(PhotoFlag::Pick),
            Some(5),
            Some(ColorLabel::Green),
        )
        .unwrap();
    engine
        .set_photo_curation(
            &[p_near],
            Some(PhotoFlag::Reject),
            Some(1),
            Some(ColorLabel::Red),
        )
        .unwrap();
    engine
        .set_photo_curation(&[p_note], None, Some(4), Some(ColorLabel::Blue))
        .unwrap();

    let st = engine.status().unwrap();
    assert_eq!(st.picked_count, 1);
    assert_eq!(st.rejected_count, 1);
    assert_eq!(st.rated_count, 3);

    // Filter by min_rating >= 4 sorted by rating_desc
    let rated = engine
        .search_photos(&SearchQuery {
            min_rating: Some(4),
            sort_by: Some(SortOrder::RatingDesc),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(rated.total, 2);
    assert_eq!(rated.items[0].id, p_beach);
    assert_eq!(rated.items[1].id, p_note);

    // Filter by color label
    let red_only = engine
        .search_photos(&SearchQuery {
            color_labels: vec![ColorLabel::Red],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(red_only.total, 1);
    assert_eq!(red_only.items[0].id, p_near);

    // One-click quarantine rejected + undo round-trip
    let q_res = engine.quarantine_rejected("user_rejected").unwrap();
    assert_eq!(q_res.moved_count, 1);
    assert_eq!(engine.status().unwrap().quarantined_count, 1);

    let undone = engine.undo_last_run(&q_res.run_id).unwrap();
    assert_eq!(undone.reverted_count, 1);
    assert_eq!(engine.status().unwrap().quarantined_count, 0);
}

#[test]
fn collections_virtual_albums_crud() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let id1 = all.items[0].id;
    let id2 = all.items[1].id;

    let col = engine.create_collection("Best of 2026").unwrap();
    assert_eq!(col.count, 0);
    engine
        .set_collection_photos(col.id, &[id1, id2], true)
        .unwrap();

    let cols = engine.list_collections().unwrap();
    assert_eq!(cols.len(), 1);
    assert_eq!(cols[0].count, 2);

    let in_col = engine
        .search_photos(&SearchQuery {
            collection_id: Some(col.id),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(in_col.total, 2);

    // Deleting a collection must NOT delete the underlying photos
    engine.delete_collection(col.id).unwrap();
    assert_eq!(engine.list_collections().unwrap().len(), 0);
    assert_eq!(engine.status().unwrap().total_photos, 6);
}

#[test]
fn import_media_copies_safely_with_collision_protection() {
    let external = TempDir::new().unwrap();
    write_test_jpeg(&external.path().join("shot_01.jpg"), 40, 80, 120);
    write_test_jpeg(&external.path().join("Trip/shot_02.jpg"), 90, 60, 30);

    let vault = TempDir::new().unwrap();
    let engine = VaultEngine::mount(vault.path(), true).unwrap();

    let sources = vec![
        external.path().join("shot_01.jpg").to_string_lossy().into_owned(),
        external.path().join("Trip").to_string_lossy().into_owned(),
    ];
    let res1 = engine.import_media(&sources, Some("Summer"), ImportMode::Copy).unwrap();
    assert_eq!(res1.copied_count, 2);
    assert_eq!(res1.collision_renamed, 0);
    assert_eq!(res1.scan.added, 2);
    // Original files untouched
    assert!(external.path().join("shot_01.jpg").exists());
    assert!(external.path().join("Trip/shot_02.jpg").exists());

    // Importing again resolves collisions safely without overwriting
    let res2 = engine.import_media(&sources, Some("Summer"), ImportMode::Copy).unwrap();
    assert_eq!(res2.copied_count, 2);
    assert_eq!(res2.collision_renamed, 2);
    assert_eq!(engine.status().unwrap().total_photos, 4);
}

#[test]
fn import_media_move_mode_does_not_duplicate_files() {
    let external = TempDir::new().unwrap();
    let src = external.path().join("single_shot.jpg");
    write_test_jpeg(&src, 55, 88, 111);

    let vault = TempDir::new().unwrap();
    let engine = VaultEngine::mount(vault.path(), true).unwrap();
    let res = engine
        .import_media(
            &[src.to_string_lossy().into_owned()],
            Some("Moved"),
            ImportMode::Move,
        )
        .unwrap();
    assert_eq!(res.copied_count, 1);
    assert!(!src.exists(), "source should be moved, not duplicated");
    assert!(vault.path().join("Photos/Moved/single_shot.jpg").exists());
}

#[test]
fn auto_separation_categorizes_screenshots_docs_blurry_and_dark() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();

    // Screenshot PNG
    let ss = image::ImageBuffer::from_pixel(1280, 720, image::Rgb([30u8, 40u8, 60u8]));
    ss.save(inbox.join("Screenshot_2026.png")).unwrap();
    // Messaging image
    write_test_jpeg(&inbox.join("IMG-20260714-WA0002.jpg"), 80, 120, 150);
    // Dark/blurry camera frame
    let dark = image::ImageBuffer::from_pixel(128, 128, image::Rgb([8u8, 8u8, 10u8]));
    dark.save(inbox.join("pocket_dark.jpg")).unwrap();
    // Document receipt
    let doc = image::ImageBuffer::from_fn(200, 200, |x, y| {
        if y % 18 < 3 && x > 16 && x < 184 {
            image::Rgb([15u8, 15u8, 15u8])
        } else {
            image::Rgb([248u8, 248u8, 246u8])
        }
    });
    doc.save(inbox.join("receipt_scan.jpg")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let st = engine.status().unwrap();
    assert_eq!(st.buckets.screenshots, 1);
    assert_eq!(st.buckets.messaging, 1);
    assert_eq!(st.buckets.documents, 1);
    assert!(st.buckets.blurry_or_dark >= 1);

    let ss_res = engine
        .search_photos(&SearchQuery {
            auto_category: Some(AutoCategory::Screenshot),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(ss_res.total, 1);
    assert_eq!(ss_res.items[0].file_name, "Screenshot_2026.png");
}

#[test]
fn multi_folder_linking_zero_copy_and_relative_catalog_invariant() {
    let dir_a = TempDir::new().unwrap();
    let dir_b = TempDir::new().unwrap();
    write_test_jpeg(&dir_a.path().join("alpha.jpg"), 20, 80, 140);
    write_test_jpeg(&dir_b.path().join("beta.jpg"), 140, 80, 20);

    let vault = TempDir::new().unwrap();
    let engine = VaultEngine::mount(vault.path(), true).unwrap();
    let links = engine
        .link_folders(&[
            dir_a.path().to_string_lossy().into_owned(),
            dir_b.path().to_string_lossy().into_owned(),
        ])
        .unwrap();
    assert_eq!(links.len(), 2);

    let scan = engine.scan(false).unwrap();
    assert_eq!(scan.added, 2);
    // Zero copies placed inside vault Photos/
    assert!(!vault.path().join("Photos/alpha.jpg").exists());

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(all.total, 2);
    for p in &all.items {
        assert_relative_path(&p.rel_path).unwrap();
        assert!(p.rel_path.starts_with("@link/"));
    }

    // Unlinking removes catalog entries without deleting original files
    engine.unlink_folder(&links[0].id).unwrap();
    assert_eq!(engine.status().unwrap().total_photos, 1);
    assert!(dir_a.path().join("alpha.jpg").exists());
}

#[test]
fn custom_condition_rules_apply_multiple_tags_and_color_and_undo() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    let ss = image::ImageBuffer::from_pixel(1280, 720, image::Rgb([30u8, 40u8, 60u8]));
    ss.save(inbox.join("Screenshot_tax.png")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let cfg = RuleConfigFile {
        version: 1,
        vault_relative_media_root: "Photos".to_string(),
        quarantine_folder: "_Duplicates_Quarantine".to_string(),
        rules: vec![RuleDefinition {
            id: "rule-ss-blue".to_string(),
            name: "Auto-tag Screenshots".to_string(),
            enabled: true,
            priority: 1,
            mode: SortMode::TagOnly,
            conditions: RuleConditions {
                all: vec![RuleCondition {
                    field: "auto_category".to_string(),
                    op: "eq".to_string(),
                    value: serde_json::json!("screenshot"),
                }],
                any: Vec::new(),
            },
            actions: RuleActions {
                add_tags: vec!["Screenshots".into(), "UI".into()],
                set_color: Some(ColorLabel::Blue),
                set_flag: Some(PhotoFlag::Pick),
                set_rating: Some(3),
                move_template: None,
                on_collision: "suffix_hash_short".to_string(),
            },
        }],
    };
    engine.save_rules(&cfg).unwrap();

    let dry = engine.run_dry_run(SortMode::TagOnly, None).unwrap();
    assert_eq!(dry.moves.len(), 1);
    assert_eq!(dry.moves[0].add_tags, vec!["Screenshots", "UI"]);
    assert_eq!(dry.moves[0].set_color, Some(ColorLabel::Blue));
    assert_eq!(dry.moves[0].set_flag, Some(PhotoFlag::Pick));

    let applied = engine.apply_sort_plan(&dry.run_id, false).unwrap();
    assert_eq!(applied.tagged_count, 2);
    let after = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(after.items[0].color_label, ColorLabel::Blue);
    assert_eq!(after.items[0].flag, PhotoFlag::Pick);
    assert_eq!(after.items[0].rating, 3);
    assert_eq!(after.items[0].tags.len(), 2);

    // Undo reverts tags, color, flag, and rating!
    engine.undo_last_run(&applied.run_id).unwrap();
    let reverted = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(reverted.items[0].color_label, ColorLabel::None);
    assert_eq!(reverted.items[0].flag, PhotoFlag::Unflagged);
    assert_eq!(reverted.items[0].rating, 0);
    assert!(reverted.items[0].tags.is_empty());
}

#[test]
fn custom_tag_folder_organize_creates_folders_and_undoes() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    // Standalone tag creation before assigning
    let greece = engine.create_tag("Greece").unwrap();
    assert_eq!(greece.name, "Greece");

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01.jpg")
        .unwrap()
        .id;
    let note_id = all
        .items
        .iter()
        .find(|p| p.file_name == "untagged_note.png")
        .unwrap()
        .id;

    engine
        .set_photo_tags(&[beach_id], &["Greece".into(), "Family".into()], &[], false)
        .unwrap();

    // Organize by tag creates Photos/Greece/beach_01.jpg
    let plan1 = engine
        .plan_custom_organize(&OrganizeRequest {
            photo_ids: vec![beach_id],
            pattern: OrganizePattern::ByTag,
            custom_folder: None,
            preferred_tag: Some("Greece".into()),
            exact_target: false,
            prefix_date: false,
        })
        .unwrap();
    assert_eq!(plan1.moves.len(), 1);
    assert_eq!(plan1.moves[0].to_rel_path, "Photos/Greece/beach_01.jpg");
    // Dry-run does not mutate disk
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());

    let applied1 = engine.apply_sort_plan(&plan1.run_id, true).unwrap();
    assert_eq!(applied1.moved_count, 1);
    assert!(tmp.path().join("Photos/Greece/beach_01.jpg").exists());

    let undone1 = engine.undo_last_run(&applied1.run_id).unwrap();
    assert_eq!(undone1.reverted_count, 1);
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());

    // Organize into custom folder creates Photos/Best Shots/untagged_note.png
    let plan2 = engine
        .plan_custom_organize(&OrganizeRequest {
            photo_ids: vec![note_id],
            pattern: OrganizePattern::CustomFolder,
            custom_folder: Some("Best Shots".into()),
            preferred_tag: None,
            exact_target: false,
            prefix_date: false,
        })
        .unwrap();
    assert_eq!(plan2.moves.len(), 1);
    assert_eq!(
        plan2.moves[0].to_rel_path,
        "Photos/Best Shots/untagged_note.png"
    );
    let applied2 = engine.apply_sort_plan(&plan2.run_id, true).unwrap();
    assert!(tmp.path().join("Photos/Best Shots/untagged_note.png").exists());
    engine.undo_last_run(&applied2.run_id).unwrap();
    assert!(tmp.path().join("inbox/untagged_note.png").exists());
}

#[test]
fn v06_thumbnails_generate_and_clear() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let first = engine.generate_thumbnails(64).unwrap();
    assert!(first.generated >= 4);
    assert!(first.cache_bytes > 0);
    assert!(tmp.path().join("vault").join("thumbs").exists());

    // Running again skips existing cached thumbs
    let second = engine.generate_thumbnails(64).unwrap();
    assert_eq!(second.generated, 0);
    assert!(second.existing >= first.generated);

    let cleared = engine.clear_thumb_cache().unwrap();
    assert_eq!(cleared, first.generated);
}

#[test]
fn v06_tag_rename_merge_delete_and_fts_sync() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap().id;
    let note_id = all.items.iter().find(|p| p.file_name == "untagged_note.png").unwrap().id;

    let typo = engine.create_tag("Grece").unwrap();
    let good = engine.create_tag("Greece").unwrap();
    engine.set_photo_tags(&[beach_id], &["Grece".into()], &[], false).unwrap();
    engine.set_photo_tags(&[note_id], &["Greece".into()], &[], false).unwrap();

    // Duplicate-name rename must fail cleanly and advise Merge
    assert!(engine.rename_tag(typo.id, "Greece").is_err());

    // Rename works when target name is unused
    let renamed = engine.rename_tag(typo.id, "Hellas").unwrap();
    assert_eq!(renamed.name, "Hellas");
    assert_eq!(renamed.count, 1);

    // Search via FTS / tag matches renamed tag
    let found = engine
        .search_photos(&SearchQuery {
            include_tags: vec!["Hellas".into()],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(found.total, 1);
    assert_eq!(found.items[0].id, beach_id);

    // Merge Hellas into Greece -> Greece now has both photos
    let merged = engine.merge_tags(renamed.id, good.id).unwrap();
    assert_eq!(merged.name, "Greece");
    assert_eq!(merged.count, 2);

    // Delete Greece keeps both photos intact
    engine.delete_tag(good.id).unwrap();
    assert!(engine.list_tags().unwrap().is_empty());
    assert_eq!(engine.search_photos(&SearchQuery::default()).unwrap().total, 6);
}

#[test]
fn v06_export_keepers_and_collision_safe_copy() {
    let tmp = setup_temp_vault();
    let export_dir = TempDir::new().unwrap();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap().id;
    let dst_str = export_dir.path().to_string_lossy().into_owned();

    let res1 = engine.export_photos(&[beach_id], &dst_str).unwrap();
    assert_eq!(res1.exported_count, 1);
    assert_eq!(res1.collision_renamed, 0);
    assert!(export_dir.path().join("beach_01.jpg").exists());
    // Vault original stays intact
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());

    // Exporting again creates a collision-safe suffix instead of overwriting
    let res2 = engine.export_photos(&[beach_id], &dst_str).unwrap();
    assert_eq!(res2.exported_count, 1);
    assert_eq!(res2.collision_renamed, 1);
}

#[test]
fn v06_empty_quarantine_requires_confirm_and_protects_active() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let dup_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01_exact_dup.jpg")
        .unwrap()
        .id;
    let keep_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01.jpg")
        .unwrap()
        .id;

    engine.quarantine_photos(&[dup_id], "dup").unwrap();
    assert_eq!(engine.status().unwrap().quarantined_count, 1);

    // Without confirm_permanent=true, must refuse
    assert!(engine.empty_quarantine(false).is_err());
    assert_eq!(engine.status().unwrap().quarantined_count, 1);

    // With confirm_permanent=true, deletes quarantined file & row while keeping active photos
    let emptied = engine.empty_quarantine(true).unwrap();
    assert_eq!(emptied.deleted_count, 1);
    assert!(emptied.audit_json_path.is_some());
    assert_eq!(engine.status().unwrap().quarantined_count, 0);
    assert!(!tmp.path().join("_Duplicates_Quarantine/beach_01_exact_dup.jpg").exists());
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());
    assert!(engine
        .search_photos(&SearchQuery::default())
        .unwrap()
        .items
        .iter()
        .any(|p| p.id == keep_id));
}

#[test]
fn v06_exact_target_organize_avoids_double_prefix() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap().id;
    let plan = engine
        .plan_custom_organize(&OrganizeRequest {
            photo_ids: vec![beach_id],
            pattern: OrganizePattern::CustomFolder,
            custom_folder: Some("Photos/Trips".into()),
            preferred_tag: None,
            exact_target: true,
            prefix_date: false,
        })
        .unwrap();
    assert_eq!(plan.moves[0].to_rel_path, "Photos/Trips/beach_01.jpg");
}

#[test]
fn v07_date_prefix_organize_and_no_double_prefix() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap();
    let date_prefix = beach.taken_at.as_deref().unwrap()[0..10].to_string();

    let plan1 = engine
        .plan_custom_organize(&OrganizeRequest {
            photo_ids: vec![beach.id],
            pattern: OrganizePattern::CustomFolder,
            custom_folder: Some("Dated".into()),
            preferred_tag: None,
            exact_target: false,
            prefix_date: true,
        })
        .unwrap();
    let expected = format!("Photos/Dated/{date_prefix}_beach_01.jpg");
    assert_eq!(plan1.moves[0].to_rel_path, expected);
    let applied = engine.apply_sort_plan(&plan1.run_id, true).unwrap();
    assert!(tmp.path().join(&expected).exists());

    // Running again with prefix_date=true must NOT double-prefix
    let plan2 = engine
        .plan_custom_organize(&OrganizeRequest {
            photo_ids: vec![beach.id],
            pattern: OrganizePattern::CustomFolder,
            custom_folder: Some("Dated".into()),
            preferred_tag: None,
            exact_target: false,
            prefix_date: true,
        })
        .unwrap();
    assert!(plan2.moves.is_empty());

    // Undo restores original path and name
    engine.undo_last_run(&applied.run_id).unwrap();
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());
}

#[test]
fn v07_restore_from_quarantine_across_remount() {
    let tmp = setup_temp_vault();
    let beach_id: i64;
    {
        let engine = VaultEngine::mount(tmp.path(), true).unwrap();
        engine.scan(false).unwrap();
        let all = engine.search_photos(&SearchQuery::default()).unwrap();
        beach_id = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap().id;
        engine.quarantine_photos(&[beach_id], "test_quar").unwrap();
        assert_eq!(engine.status().unwrap().quarantined_count, 1);
    }

    // Remount simulates restarting the app days later
    let engine2 = VaultEngine::mount(tmp.path(), true).unwrap();
    let restored = engine2.restore_from_quarantine(&[beach_id]).unwrap();
    assert_eq!(restored.moved_count, 1);
    assert_eq!(engine2.status().unwrap().quarantined_count, 0);
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());

    let p = engine2
        .search_photos(&SearchQuery::default())
        .unwrap()
        .items
        .into_iter()
        .find(|x| x.id == beach_id)
        .unwrap();
    assert_eq!(p.status, PhotoStatus::Active);
    assert_eq!(p.flag, PhotoFlag::Unflagged);
    assert_eq!(p.rel_path, "inbox/beach_01.jpg");
}

#[test]
fn v07_vault_analytics_and_reclaimable_bytes() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let beach_id = all.items.iter().find(|p| p.file_name == "beach_01.jpg").unwrap().id;
    engine.set_photo_tags(&[beach_id], &["Greece".into()], &[], false).unwrap();

    let status = engine.status().unwrap();
    assert!(status.total_bytes > 0);
    assert!(status.reclaimable_bytes > 0);

    let stats = engine.get_analytics().unwrap();
    assert_eq!(stats.total_photos, 6);
    assert_eq!(stats.total_bytes, status.total_bytes);
    assert_eq!(stats.reclaimable_bytes, status.reclaimable_bytes);
    assert!(stats.exact_duplicate_extras >= 1);
    assert!(stats.exact_duplicate_bytes > 0);
    assert!(!stats.by_year.is_empty());
    assert!(!stats.by_extension.is_empty());
    assert!(stats.top_tags.iter().any(|t| t.name == "Greece" && t.count == 1));
    assert!(!stats.top_folders.is_empty());
}

#[test]
fn v08_sync_from_catalog_merges_by_sha256_without_touching_files() {
    let pc_tmp = TempDir::new().unwrap();
    let lacie_tmp = TempDir::new().unwrap();

    // Same exact image bytes stored under DIFFERENT paths and names
    let pc_img = pc_tmp.path().join("inbox/beach_01.jpg");
    let lacie_img = lacie_tmp.path().join("Photos/2026/Trips/renamed_beach.jpg");
    fs::create_dir_all(pc_img.parent().unwrap()).unwrap();
    fs::create_dir_all(lacie_img.parent().unwrap()).unwrap();
    fs::copy(fixtures_dir().join("inbox/beach_01.jpg"), &pc_img).unwrap();
    fs::copy(&pc_img, &lacie_img).unwrap();
    let hash_before = compute_sha256(&lacie_img).unwrap();

    // Curate on PC workbench vault
    {
        let pc = VaultEngine::mount(pc_tmp.path(), true).unwrap();
        pc.scan(false).unwrap();
        let pid = pc.search_photos(&SearchQuery::default()).unwrap().items[0].id;
        pc.set_photo_tags(&[pid], &["Greece".into(), "Summer".into()], &[], false)
            .unwrap();
        pc.set_photo_curation(
            &[pid],
            Some(PhotoFlag::Pick),
            Some(5),
            Some(ColorLabel::Green),
        )
        .unwrap();
        let col = pc.create_collection("Print Picks").unwrap();
        pc.set_collection_photos(col.id, &[pid], true).unwrap();
    }

    // Mount LaCie archive vault with its own existing tag ("Archive")
    let lacie = VaultEngine::mount(lacie_tmp.path(), true).unwrap();
    lacie.scan(false).unwrap();
    let lpid = lacie.search_photos(&SearchQuery::default()).unwrap().items[0].id;
    lacie
        .set_photo_tags(&[lpid], &["Archive".into()], &[], false)
        .unwrap();

    // Self-sync guard
    assert!(lacie
        .sync_from_catalog(&lacie_tmp.path().to_string_lossy(), true)
        .is_err());

    // Dry-run preview must NOT mutate LaCie vault yet
    let preview = lacie
        .sync_from_catalog(&pc_tmp.path().to_string_lossy(), true)
        .unwrap();
    assert!(preview.dry_run);
    assert_eq!(preview.matched_photos, 1);
    assert_eq!(preview.tags_to_add, 2);
    assert_eq!(preview.ratings_updated, 1);
    assert_eq!(preview.flags_updated, 1);
    assert_eq!(preview.colors_updated, 1);
    assert_eq!(preview.collections_to_add, 1);
    assert_eq!(
        lacie.search_photos(&SearchQuery::default()).unwrap().items[0].tags,
        vec!["Archive".to_string()]
    );

    // Apply sync -> union of tags, upgraded rating/flag/color, collection created
    let applied = lacie
        .sync_from_catalog(&pc_tmp.path().to_string_lossy(), false)
        .unwrap();
    assert!(!applied.dry_run);
    let after = &lacie.search_photos(&SearchQuery::default()).unwrap().items[0];
    assert!(after.tags.contains(&"Archive".to_string()));
    assert!(after.tags.contains(&"Greece".to_string()));
    assert!(after.tags.contains(&"Summer".to_string()));
    assert_eq!(after.rating, 5);
    assert_eq!(after.flag, PhotoFlag::Pick);
    assert_eq!(after.color_label, ColorLabel::Green);
    assert!(lacie
        .list_collections()
        .unwrap()
        .iter()
        .any(|c| c.name == "Print Picks" && c.count == 1));

    // Image file on disk is 100% untouched
    assert_eq!(compute_sha256(&lacie_img).unwrap(), hash_before);
}

#[test]
fn v09_smartphone_videos_indexed_dated_and_categorized() {
    let tmp = setup_temp_vault();
    let vid1 = tmp.path().join("inbox/VID_20260714_183000.mp4");
    let vid2 = tmp.path().join("inbox/VID_20260714_183000_copy.mp4");
    fs::write(&vid1, b"fake-mp4-video-stream-payload-123456").unwrap();
    fs::write(&vid2, b"fake-mp4-video-stream-payload-123456").unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    let sum = engine.scan(false).unwrap();
    assert_eq!(sum.scanned_files, 8);
    // No scan warning should be emitted for mp4 videos
    assert!(!sum.warnings.iter().any(|w| w.rel_path.ends_with(".mp4")));

    let st = engine.status().unwrap();
    assert_eq!(st.buckets.videos, 2);

    let vids = engine
        .search_photos(&SearchQuery {
            auto_category: Some(AutoCategory::Video),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(vids.total, 2);
    assert!(vids.items[0].taken_at.as_deref().unwrap().starts_with("2026-07-14"));

    // Exact duplicate video detection via sha256 works automatically
    let dups = engine.find_duplicates(8).unwrap();
    assert!(dups
        .exact_clusters
        .iter()
        .any(|c| c.photos.iter().any(|p| p.auto_category == AutoCategory::Video)));
}

#[test]
fn quarantine_groups_pairs_exact_and_near_duplicates_with_originals() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let exact_dup_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01_exact_dup.jpg")
        .unwrap()
        .id;
    let near_dup_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01_near.jpg")
        .unwrap()
        .id;
    let note_id = all
        .items
        .iter()
        .find(|p| p.file_name == "untagged_note.png")
        .unwrap()
        .id;

    engine
        .quarantine_photos(&[exact_dup_id, near_dup_id, note_id], "test_grouping")
        .unwrap();

    let report = engine.get_quarantine_groups(16).unwrap();
    assert_eq!(report.groups.len(), 1);
    let g = &report.groups[0];
    assert_eq!(g.kind, "exact");
    assert_eq!(g.kept_original.file_name, "beach_01.jpg");
    let dup_names: Vec<&str> = g.duplicates.iter().map(|d| d.file_name.as_str()).collect();
    assert!(dup_names.contains(&"beach_01_exact_dup.jpg"));
    assert!(dup_names.contains(&"beach_01_near.jpg"));

    assert_eq!(report.unmatched.len(), 1);
    assert_eq!(report.unmatched[0].file_name, "untagged_note.png");
}

#[test]
fn swap_quarantine_original_is_atomic_and_reversible_via_undo() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let orig_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01.jpg")
        .unwrap()
        .id;
    let dup_id = all
        .items
        .iter()
        .find(|p| p.file_name == "beach_01_exact_dup.jpg")
        .unwrap()
        .id;

    engine.quarantine_photos(&[dup_id], "dup_quar").unwrap();
    assert!(tmp.path().join("inbox/beach_01.jpg").exists());
    assert!(tmp
        .path()
        .join("_Duplicates_Quarantine/beach_01_exact_dup.jpg")
        .exists());

    // Swap: promote dup_id to Active, move orig_id to Quarantine
    let swap = engine.swap_quarantine_original(dup_id, orig_id).unwrap();
    assert!(!swap.rolled_back);
    assert_eq!(swap.moved_count, 2);

    assert!(tmp.path().join("_Duplicates_Quarantine/beach_01.jpg").exists());
    assert!(tmp.path().join("inbox/beach_01_exact_dup.jpg").exists());

    let after = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(
        after.items.iter().find(|p| p.id == dup_id).unwrap().status,
        PhotoStatus::Active
    );
    assert_eq!(
        after.items.iter().find(|p| p.id == orig_id).unwrap().status,
        PhotoStatus::Quarantined
    );

    // Undo reverts BOTH files and statuses atomically
    let undo = engine.undo_last_run(&swap.run_id).unwrap();
    assert_eq!(undo.reverted_count, 2);

    assert!(tmp.path().join("inbox/beach_01.jpg").exists());
    assert!(tmp
        .path()
        .join("_Duplicates_Quarantine/beach_01_exact_dup.jpg")
        .exists());

    let reverted = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(
        reverted
            .items
            .iter()
            .find(|p| p.id == orig_id)
            .unwrap()
            .status,
        PhotoStatus::Active
    );
    assert_eq!(
        reverted
            .items
            .iter()
            .find(|p| p.id == dup_id)
            .unwrap()
            .status,
        PhotoStatus::Quarantined
    );
}

#[test]
fn v11_empty_quarantine_category_only_deletes_targeted_category() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("camera_keep.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("IMG-20260714-WA0042.jpg"), 180, 90, 60);
    let ss = image::ImageBuffer::from_pixel(1280, 720, image::Rgb([30u8, 40u8, 60u8]));
    ss.save(inbox.join("Screenshot_2026.png")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    assert_eq!(all.total, 3);
    let ids: Vec<i64> = all.items.iter().map(|p| p.id).collect();
    engine.quarantine_photos(&ids, "mixed_test").unwrap();

    // Delete ONLY Messaging (WhatsApp/Telegram/Viber)
    let res = engine
        .empty_quarantine_category(true, Some(AutoCategory::Messaging))
        .unwrap();
    assert_eq!(res.deleted_count, 1);

    let remaining = engine
        .search_photos(&SearchQuery {
            status: Some(PhotoStatus::Quarantined),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(remaining.total, 2);
    let names: Vec<&str> = remaining.items.iter().map(|p| p.file_name.as_str()).collect();
    assert!(names.contains(&"camera_keep.jpg"));
    assert!(names.contains(&"Screenshot_2026.png"));
    assert!(!names.contains(&"IMG-20260714-WA0042.jpg"));
    assert!(!tmp
        .path()
        .join("_Duplicates_Quarantine/IMG-20260714-WA0042.jpg")
        .exists());
    assert!(tmp
        .path()
        .join("_Duplicates_Quarantine/camera_keep.jpg")
        .exists());
}

#[test]
fn v11_folder_prefix_boundary_and_messenger_folder_detection() {
    let tmp = TempDir::new().unwrap();
    let trip = tmp.path().join("Photos/Trip");
    let trip26 = tmp.path().join("Photos/Trip2026");
    let tg = tmp.path().join("Telegram");
    let viber = tmp.path().join("Viber Images");
    fs::create_dir_all(&trip).unwrap();
    fs::create_dir_all(&trip26).unwrap();
    fs::create_dir_all(&tg).unwrap();
    fs::create_dir_all(&viber).unwrap();

    write_test_jpeg(&trip.join("a.jpg"), 20, 80, 140);
    write_test_jpeg(&trip26.join("b.jpg"), 140, 80, 20);
    write_test_jpeg(&tg.join("photo_2026_01.jpg"), 90, 90, 190);
    write_test_jpeg(&viber.join("img_0001.jpg"), 190, 60, 160);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    // Folder prefix boundary: Photos/Trip must NOT include Photos/Trip2026/b.jpg
    let trip_res = engine
        .search_photos(&SearchQuery {
            folder_prefix: Some("Photos/Trip".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(trip_res.total, 1);
    assert_eq!(trip_res.items[0].file_name, "a.jpg");

    // Telegram/ and Viber Images/ auto-categorize as Messaging
    let msg_res = engine
        .search_photos(&SearchQuery {
            auto_category: Some(AutoCategory::Messaging),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(msg_res.total, 2);
}

#[test]
fn v12_multi_category_filter_combines_photos_and_videos() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("cam.jpg"), 40, 120, 200);
    fs::write(inbox.join("clip.mp4"), b"fake-mp4-stream-payload-987654").unwrap();
    let ss = image::ImageBuffer::from_pixel(1280, 720, image::Rgb([30u8, 40u8, 60u8]));
    ss.save(inbox.join("Screenshot_01.png")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    // Multi-filter: Photo + Video returns both, excludes Screenshot
    let combined = engine
        .search_photos(&SearchQuery {
            auto_categories: vec![AutoCategory::Photo, AutoCategory::Video],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(combined.total, 2);
    let names: Vec<&str> = combined.items.iter().map(|p| p.file_name.as_str()).collect();
    assert!(names.contains(&"cam.jpg"));
    assert!(names.contains(&"clip.mp4"));

    // Inline search operator: type:video
    let inline_vid = engine
        .search_photos(&SearchQuery {
            text: Some("type:video".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(inline_vid.total, 1);
    assert_eq!(inline_vid.items[0].file_name, "clip.mp4");

    // Inline combined comma operator: type:photo,video
    let inline_both = engine
        .search_photos(&SearchQuery {
            text: Some("type:photo,video".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(inline_both.total, 2);
}

#[test]
fn v13_date_import_merges_existing_dates_and_skips_exact_duplicates() {
    let dump1 = TempDir::new().unwrap();
    let dump2 = TempDir::new().unwrap();
    let vault = TempDir::new().unwrap();

    // Dump 1: July 2026 photo
    let p1 = dump1.path().join("IMG_20260714_01.jpg");
    write_test_jpeg(&p1, 20, 80, 160);

    // Dump 2: (a) prior date 2023-05-02, (b) exact dup of p1, (c) DIFFERENT photo with SAME name as p1
    let prior = dump2.path().join("IMG_20230502_old.jpg");
    let exact_dup = dump2.path().join("IMG_20260714_copy.jpg");
    let same_name_diff = dump2.path().join("IMG_20260714_01.jpg");
    write_test_jpeg(&prior, 120, 40, 200);
    fs::copy(&p1, &exact_dup).unwrap();
    write_test_jpeg(&same_name_diff, 220, 180, 30);

    let engine = VaultEngine::mount(vault.path(), true).unwrap();

    let res1 = engine
        .import_media_with_options(
            &[p1.to_string_lossy().into_owned()],
            None,
            ImportMode::Copy,
            Some(DateFolderLayout::YearMonth),
            true,
            |_, _, _, _| {},
        )
        .unwrap();
    assert_eq!(res1.copied_count, 1);
    assert!(vault.path().join("Photos/2026/07/IMG_20260714_01.jpg").exists());

    let res2 = engine
        .import_media_with_options(
            &[
                prior.to_string_lossy().into_owned(),
                exact_dup.to_string_lossy().into_owned(),
                same_name_diff.to_string_lossy().into_owned(),
            ],
            None,
            ImportMode::Copy,
            Some(DateFolderLayout::YearMonth),
            true,
            |_, _, _, _| {},
        )
        .unwrap();
    assert_eq!(res2.copied_count, 2);
    assert_eq!(res2.skipped_count, 1); // exact duplicate skipped!
    assert_eq!(res2.collision_renamed, 1); // different photo same filename safely renamed!
    assert!(vault.path().join("Photos/2023/05/IMG_20230502_old.jpg").exists());
    assert!(vault.path().join("Photos/2026/07/IMG_20260714_01.jpg").exists());
    assert_eq!(engine.status().unwrap().total_photos, 3);
}

#[test]
fn v13_indexed_sql_multi_tag_and_favorite_filter() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("greece_fam.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("greece_solo.jpg"), 180, 90, 60);
    fs::write(inbox.join("VID_20260714_fav.mp4"), b"fav-video-stream-bytes-123").unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let fam_id = all.items.iter().find(|p| p.file_name == "greece_fam.jpg").unwrap().id;
    let solo_id = all.items.iter().find(|p| p.file_name == "greece_solo.jpg").unwrap().id;
    let vid_id = all.items.iter().find(|p| p.file_name == "VID_20260714_fav.mp4").unwrap().id;

    // Incremental FTS5 tag updates
    engine.set_photo_tags(&[fam_id], &["Greece".into(), "Family".into()], &[], false).unwrap();
    engine.set_photo_tags(&[solo_id], &["Greece".into()], &[], false).unwrap();
    engine.set_photo_tags(&[vid_id], &["Greece".into(), "Family".into()], &[], false).unwrap();

    // Mark fam_id and vid_id as Favorite (rating = 5)
    engine.set_photo_curation(&[fam_id, vid_id], None, Some(5), None).unwrap();

    // Multi-tag AND + Favorite
    let res = engine
        .search_photos(&SearchQuery {
            include_tags: vec!["Greece".into(), "Family".into()],
            include_tags_mode: TagMatchMode::And,
            favorite_only: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(res.total, 2);

    // Inline is:fav + type:video + tag:Greece
    let vid_fav = engine
        .search_photos(&SearchQuery {
            text: Some("tag:Greece is:fav type:video".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(vid_fav.total, 1);
    assert_eq!(vid_fav.items[0].file_name, "VID_20260714_fav.mp4");

    // Incremental FTS5 search matches newly added tag "Family"
    let fts_fam = engine
        .search_photos(&SearchQuery {
            text: Some("Family".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(fts_fam.total, 2);
}

#[test]
fn v14_packed_thumbs_sqlite_generate_read_and_clear() {
    let tmp = setup_temp_vault();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let res = engine.generate_thumbnails(64).unwrap();
    assert!(res.generated >= 4);
    assert!(res.cache_bytes > 0);
    assert!(chronovault_engine::scanner::thumbs_db_path(tmp.path()).exists());

    let first_photo = engine
        .search_photos(&SearchQuery {
            auto_category: Some(AutoCategory::Photo),
            ..Default::default()
        })
        .unwrap()
        .items
        .into_iter()
        .find(|p| p.phash != "corrupt" && p.phash != "unsupported")
        .unwrap();
    let key = &first_photo.sha256[..16];
    let bytes = chronovault_engine::scanner::read_packed_thumb(tmp.path(), key).unwrap();
    assert!(bytes.len() > 200);
    assert_eq!(&bytes[0..2], &[0xFF, 0xD8]); // Valid JPEG SOI

    let cleared = engine.clear_thumb_cache().unwrap();
    assert_eq!(cleared, res.generated);
    assert!(chronovault_engine::scanner::read_packed_thumb(tmp.path(), key).is_none());
}

#[test]
fn v14_search_facets_date_range_and_cooccurrence() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("IMG_20250610_a.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("IMG_20250820_b.jpg"), 180, 90, 60);
    write_test_jpeg(&inbox.join("IMG_20260115_c.jpg"), 90, 200, 100);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let id_a = all.items.iter().find(|p| p.file_name == "IMG_20250610_a.jpg").unwrap().id;
    let id_b = all.items.iter().find(|p| p.file_name == "IMG_20250820_b.jpg").unwrap().id;
    let id_c = all.items.iter().find(|p| p.file_name == "IMG_20260115_c.jpg").unwrap().id;

    engine.set_photo_tags(&[id_a], &["Greece".into(), "Beach".into()], &[], false).unwrap();
    engine.set_photo_tags(&[id_b], &["Greece".into(), "Family".into()], &[], false).unwrap();
    engine.set_photo_tags(&[id_c], &["Ski".into()], &[], false).unwrap();

    let facets = engine
        .get_search_facets(&SearchQuery {
            include_tags: vec!["Greece".into()],
            date_from: Some("2025-07-01".into()),
            date_to: Some("2025-12-31".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(facets.total_matches, 1);
    // active_dates ignores date bounds so calendar still highlights both Greece days
    assert_eq!(facets.active_dates, vec!["2025-06-10", "2025-08-20"]);
    let fam_cnt = facets.tag_counts.iter().find(|t| t.name == "Family").unwrap().count;
    let beach_cnt = facets.tag_counts.iter().find(|t| t.name == "Beach").unwrap().count;
    assert_eq!(fam_cnt, 1);
    assert_eq!(beach_cnt, 0);
}

#[test]
fn v14_export_filtered_by_tags_favorites_date_range_and_layouts() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("IMG_20250610_fav.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("IMG_20250820_norm.jpg"), 180, 90, 60);
    write_test_jpeg(&inbox.join("IMG_20260115_fav2.jpg"), 90, 200, 100);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let id1 = all.items.iter().find(|p| p.file_name == "IMG_20250610_fav.jpg").unwrap().id;
    let id2 = all.items.iter().find(|p| p.file_name == "IMG_20250820_norm.jpg").unwrap().id;
    let id3 = all.items.iter().find(|p| p.file_name == "IMG_20260115_fav2.jpg").unwrap().id;

    engine.set_photo_tags(&[id1, id2], &["Greece".into()], &[], false).unwrap();
    engine.set_photo_tags(&[id3], &["Winter".into()], &[], false).unwrap();
    engine.set_photo_curation(&[id1, id3], None, Some(5), None).unwrap();

    // Default SingleFolder export: Greece + Favorite in 2025
    let out_single = TempDir::new().unwrap();
    let r1 = engine
        .export_filtered_photos_with_progress(
            &ExportRequest {
                query: Some(SearchQuery {
                    include_tags: vec!["Greece".into()],
                    favorite_only: true,
                    date_from: Some("2025-01-01".into()),
                    date_to: Some("2025-12-31".into()),
                    ..Default::default()
                }),
                photo_ids: None,
                destination_dir: out_single.path().to_string_lossy().into_owned(),
                layout: ExportLayout::SingleFolder,
                preferred_tags: vec![],
            },
            |_, _, _| {},
        )
        .unwrap();
    assert_eq!(r1.exported_count, 1);
    assert!(out_single.path().join("IMG_20250610_fav.jpg").exists());

    // ByTag export: all Favorites
    let out_tag = TempDir::new().unwrap();
    let r2 = engine
        .export_filtered_photos_with_progress(
            &ExportRequest {
                query: Some(SearchQuery {
                    favorite_only: true,
                    ..Default::default()
                }),
                photo_ids: None,
                destination_dir: out_tag.path().to_string_lossy().into_owned(),
                layout: ExportLayout::ByTag,
                preferred_tags: vec!["Greece".into(), "Winter".into()],
            },
            |_, _, _| {},
        )
        .unwrap();
    assert_eq!(r2.exported_count, 2);
    assert!(out_tag.path().join("Greece/IMG_20250610_fav.jpg").exists());
    assert!(out_tag.path().join("Winter/IMG_20260115_fav2.jpg").exists());

    // ByDate export: all active
    let out_date = TempDir::new().unwrap();
    let r3 = engine
        .export_filtered_photos_with_progress(
            &ExportRequest {
                query: Some(SearchQuery {
                    status: Some(PhotoStatus::Active),
                    ..Default::default()
                }),
                photo_ids: None,
                destination_dir: out_date.path().to_string_lossy().into_owned(),
                layout: ExportLayout::ByDate,
                preferred_tags: vec![],
            },
            |_, _, _| {},
        )
        .unwrap();
    assert_eq!(r3.exported_count, 3);
    assert!(out_date.path().join("2025/06/IMG_20250610_fav.jpg").exists());
    assert!(out_date.path().join("2026/01/IMG_20260115_fav2.jpg").exists());
}

#[test]
fn v15_each_new_tag_gets_unique_color_even_past_palette() {
    let tmp = TempDir::new().unwrap();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();

    let mut colors = std::collections::HashSet::new();
    let mut ids = Vec::new();
    for i in 0..30 {
        let t = engine.create_tag(&format!("Tag_{i:02}")).unwrap();
        assert!(
            colors.insert(t.color_hex.to_ascii_lowercase()),
            "Duplicate tag color generated for Tag_{i:02}: {}",
            t.color_hex
        );
        ids.push((t.id, t.color_hex));
    }

    // Delete one tag and create another — all 30 active tags must remain unique
    engine.delete_tag(ids[5].0).unwrap();
    let replacement = engine.create_tag("Tag_Replacement").unwrap();
    let all_tags = engine.list_tags().unwrap();
    let active_colors: std::collections::HashSet<String> = all_tags
        .iter()
        .map(|t| t.color_hex.to_ascii_lowercase())
        .collect();
    assert_eq!(active_colors.len(), all_tags.len());
    assert!(active_colors.contains(&replacement.color_hex.to_ascii_lowercase()));
}

#[test]
fn v15_delete_rejected_permanently_and_delete_selected_quarantine() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    let quar = tmp.path().join("_Duplicates_Quarantine");
    fs::create_dir_all(&inbox).unwrap();
    fs::create_dir_all(&quar).unwrap();
    write_test_jpeg(&inbox.join("keep_me.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("reject_me.jpg"), 180, 90, 60);
    write_test_jpeg(&inbox.join("dup_target.jpg"), 90, 200, 100);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let keep_id = all.items.iter().find(|p| p.file_name == "keep_me.jpg").unwrap().id;
    let reject_id = all.items.iter().find(|p| p.file_name == "reject_me.jpg").unwrap().id;
    let dup_id = all.items.iter().find(|p| p.file_name == "dup_target.jpg").unwrap().id;

    engine.set_photo_curation(&[keep_id], Some(PhotoFlag::Pick), None, None).unwrap();
    engine.set_photo_curation(&[reject_id], Some(PhotoFlag::Reject), None, None).unwrap();
    engine.quarantine_photos(&[dup_id], "test_dup").unwrap();

    // Must refuse without confirm_permanent
    assert!(engine.delete_rejected_permanently(false).is_err());
    assert!(engine.delete_quarantined_photos(&[dup_id], false).is_err());

    let del_rej = engine.delete_rejected_permanently(true).unwrap();
    assert_eq!(del_rej.deleted_count, 1);
    assert!(!inbox.join("reject_me.jpg").exists());
    assert!(inbox.join("keep_me.jpg").exists());

    // Delete ONLY marked quarantine item (guard ignores keep_id even if accidentally passed)
    let del_q = engine.delete_quarantined_photos(&[dup_id, keep_id], true).unwrap();
    assert_eq!(del_q.deleted_count, 1);
    assert!(inbox.join("keep_me.jpg").exists());
    assert_eq!(engine.status().unwrap().total_photos, 1);
}

#[test]
fn v15_cancel_flag_stops_export_cleanly() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("a.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("b.jpg"), 180, 90, 60);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    let out = TempDir::new().unwrap();
    chronovault_engine::request_cancel();
    let res = engine
        .export_filtered_photos_with_progress(
            &ExportRequest {
                query: Some(SearchQuery::default()),
                photo_ids: None,
                destination_dir: out.path().to_string_lossy().into_owned(),
                layout: ExportLayout::SingleFolder,
                preferred_tags: vec![],
            },
            |_, _, _| {},
        )
        .unwrap();
    chronovault_engine::reset_cancel();

    assert_eq!(res.exported_count, 0);
    assert!(res.warnings.iter().any(|w| w.reason.to_lowercase().contains("cancel")));
}

#[test]
fn v16_exif_orientation_and_flush_vault() {
    let tmp = TempDir::new().unwrap();
    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.flush_vault().unwrap();

    // Rotate a 40x20 landscape buffer with EXIF orientation 6 (90° CW) -> 20x40 portrait
    let img = image::DynamicImage::ImageRgb8(image::RgbImage::new(40, 20));
    let rotated = chronovault_engine::scanner::apply_exif_orientation(img, 6);
    assert_eq!(rotated.width(), 20);
    assert_eq!(rotated.height(), 40);

    // Malformed / non-JPEG bytes must safely return orientation 1
    let bad = tmp.path().join("not_a_jpeg.jpg");
    fs::write(&bad, b"garbage").unwrap();
    assert_eq!(chronovault_engine::scanner::read_jpeg_exif_orientation(&bad), 1);
}

#[test]
fn v17_on_the_fly_400px_thumb_generation_and_cache() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    let big = inbox.join("big_photo.jpg");
    let img = image::RgbImage::from_fn(1200, 800, |x, y| {
        image::Rgb([(x % 255) as u8, (y % 255) as u8, 120])
    });
    img.save(&big).unwrap();

    // First call misses cache, resizes on-the-fly to <= 400px, and stores into thumbs.sqlite
    let generated = chronovault_engine::scanner::read_or_generate_packed_thumb(
        tmp.path(),
        "testkey123456789",
        Some(&big),
    )
    .unwrap();
    assert_eq!(&generated[0..2], &[0xFF, 0xD8]);
    let decoded = image::load_from_memory(&generated).unwrap();
    assert!(decoded.width() <= 400 && decoded.height() <= 400);

    // Second call with NO source path hits packed SQLite cache directly
    let cached = chronovault_engine::scanner::read_or_generate_packed_thumb(
        tmp.path(),
        "testkey123456789",
        None,
    )
    .unwrap();
    assert_eq!(cached, generated);
}

#[test]
fn v17_safe_eject_flushes_and_closes_thumb_reader() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    let pic = inbox.join("eject_test.jpg");
    let img = image::RgbImage::from_fn(600, 400, |x, y| {
        image::Rgb([(x % 255) as u8, 100, (y % 255) as u8])
    });
    img.save(&pic).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    let gen = chronovault_engine::scanner::read_or_generate_packed_thumb(
        tmp.path(),
        "ejectkey00000001",
        Some(&pic),
    )
    .unwrap();
    assert!(!gen.is_empty());
    // Reading populates the cached THUMB_READER handle.
    let read1 = chronovault_engine::scanner::read_packed_thumb(tmp.path(), "ejectkey00000001").unwrap();
    assert_eq!(read1, gen);

    // Flush + close reader + drop engine must succeed and release handles cleanly.
    engine.flush_vault().unwrap();
    chronovault_engine::scanner::close_thumb_reader();
    drop(engine);

    // Remount and re-read must still work cleanly after safe eject.
    let engine2 = VaultEngine::mount(tmp.path(), true).unwrap();
    let read2 = chronovault_engine::scanner::read_packed_thumb(tmp.path(), "ejectkey00000001").unwrap();
    assert_eq!(read2, gen);
    engine2.flush_vault().unwrap();
}

#[test]
fn v18_soft_trash_and_restore_from_vault_trash() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("precious_keep.jpg"), 40, 120, 200);
    write_test_jpeg(&inbox.join("oops_reject.jpg"), 180, 90, 60);

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let reject_id = all
        .items
        .iter()
        .find(|p| p.file_name == "oops_reject.jpg")
        .unwrap()
        .id;

    engine
        .set_photo_curation(&[reject_id], Some(PhotoFlag::Reject), None, None)
        .unwrap();
    let res = engine.delete_rejected_permanently(true).unwrap();
    assert_eq!(res.deleted_count, 1);
    assert!(res
        .trash_destination
        .as_deref()
        .unwrap_or("")
        .starts_with("_Vault_Trash/"));
    assert!(!inbox.join("oops_reject.jpg").exists());

    // _Vault_Trash must be listed as recoverable and skipped by scanner
    let trashed = engine.list_vault_trash();
    assert_eq!(trashed.len(), 1);
    assert_eq!(trashed[0].file_name, "oops_reject.jpg");
    assert_eq!(engine.scan(false).unwrap().scanned_files, 1);

    // 1-click restore brings the file back intact
    let restored = engine.restore_vault_trash(&[]).unwrap();
    assert_eq!(restored, 1);
    assert!(inbox.join("oops_reject.jpg").exists());
    assert!(engine.list_vault_trash().is_empty());
    assert_eq!(engine.scan(false).unwrap().scanned_files, 2);
}

#[test]
fn v18_last_copy_guard_rolling_backups_and_notice() {
    let tmp = TempDir::new().unwrap();
    let inbox = tmp.path().join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    write_test_jpeg(&inbox.join("unique_photo.jpg"), 20, 80, 220);
    write_test_jpeg(&inbox.join("pair_a.jpg"), 150, 150, 30);
    fs::copy(inbox.join("pair_a.jpg"), inbox.join("pair_b.jpg")).unwrap();

    let engine = VaultEngine::mount(tmp.path(), true).unwrap();
    engine.scan(false).unwrap();

    // Legacy "!! DO NOT DELETE - CONTAINS PHOTOS.txt" notice must NOT be written,
    // and any stale copy must be automatically cleaned up on scan.
    let notice_path = tmp
        .path()
        .join(chronovault_engine::safety::VAULT_NOTICE_FILE);
    assert!(!notice_path.exists());
    fs::write(&notice_path, "legacy notice").unwrap();
    assert!(notice_path.exists());
    engine.scan(true).unwrap();
    assert!(!notice_path.exists());

    // Portable action history JSON round-trip persists cleanly
    assert_eq!(engine.load_action_history().unwrap(), "[]");
    engine.save_action_history(r#"[{"id":"1"}]"#).unwrap();
    assert_eq!(engine.load_action_history().unwrap(), r#"[{"id":"1"}]"#);

    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let unique_id = all
        .items
        .iter()
        .find(|p| p.file_name == "unique_photo.jpg")
        .unwrap()
        .id;
    let pair_a_id = all
        .items
        .iter()
        .find(|p| p.file_name == "pair_a.jpg")
        .unwrap()
        .id;
    let pair_b_id = all
        .items
        .iter()
        .find(|p| p.file_name == "pair_b.jpg")
        .unwrap()
        .id;

    // Last-Copy Guard refuses to quarantine a unique file under exact_duplicate_bulk
    let res_unique = engine
        .quarantine_photos(&[unique_id], "exact_duplicate_bulk")
        .unwrap();
    assert_eq!(res_unique.moved_count, 0);
    assert!(!res_unique.conflicts.is_empty());
    assert!(inbox.join("unique_photo.jpg").exists());

    // Passing BOTH copies of a duplicate pair must keep at least 1 copy active
    let res_pair = engine
        .quarantine_photos(&[pair_a_id, pair_b_id], "exact_duplicate_bulk")
        .unwrap();
    assert_eq!(res_pair.moved_count, 1);
    assert_eq!(res_pair.conflicts.len(), 1);

    // Manually quarantine the unique file, then confirm Empty All Quarantine protects it
    engine.quarantine_photos(&[unique_id], "manual_review").unwrap();
    let emptied = engine.empty_quarantine(true).unwrap();
    assert_eq!(emptied.deleted_count, 1); // only the true duplicate (pair copy)
    assert_eq!(emptied.skipped_last_copy, 1); // unique_photo protected
    assert!(tmp
        .path()
        .join("_Duplicates_Quarantine/unique_photo.jpg")
        .exists());

    // Rolling backups capped at 3
    for _ in 0..5 {
        chronovault_engine::safety::backup_catalog_rolling(tmp.path(), engine.conn(), 3, false);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let backup_count = fs::read_dir(tmp.path().join("vault/backups"))
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".sqlite"))
        .count();
    assert!(backup_count <= 3 && backup_count >= 1);
}

#[test]
fn portable_linked_main_folder_with_subfolders_survives_drive_move_and_unlink() {
    let drive_e = TempDir::new().unwrap();
    let app_dir_e = drive_e.path().join("ChronoVault");
    let main_photos_e = drive_e.path().join("AllPhotos");
    let beach_e = main_photos_e.join("2024/Greece/beach.jpg");
    let cake_e = main_photos_e.join("2025/Family/Birthdays/cake.jpg");
    fs::create_dir_all(&app_dir_e).unwrap();
    write_test_jpeg(&beach_e, 10, 120, 200);
    write_test_jpeg(&cake_e, 200, 90, 40);

    let link_id: String;
    {
        let engine = VaultEngine::mount_with_link_only(&app_dir_e, true, true).unwrap();
        let links = engine
            .link_folders(&[main_photos_e.to_string_lossy().into_owned()])
            .unwrap();
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].label, "AllPhotos");
        assert_eq!(links[0].rel_to_vault.as_deref(), Some("../AllPhotos"));
        link_id = links[0].id.clone();

        let scan = engine.scan(false).unwrap();
        assert_eq!(scan.added, 2);

        // Human-readable folder tree without raw "@link" pseudo-node
        let folders = engine.list_folders().unwrap();
        assert!(!folders.iter().any(|f| f.path == "@link"));
        let names: Vec<&str> = folders.iter().map(|f| f.name.as_str()).collect();
        for expected in ["AllPhotos", "2024", "Greece", "2025", "Family", "Birthdays"] {
            assert!(
                names.contains(&expected),
                "expected folder '{expected}' in {names:?}"
            );
        }
        assert!(folders
            .iter()
            .filter(|f| f.path.starts_with("@link/"))
            .all(|f| f.mode_badge == "Linked"));

        let all = engine.search_photos(&SearchQuery::default()).unwrap();
        assert_eq!(all.total, 2);
        let beach_id = all
            .items
            .iter()
            .find(|p| p.file_name == "beach.jpg")
            .unwrap()
            .id;
        engine
            .set_photo_tags(&[beach_id], &["Summer".into()], &[], false)
            .unwrap();
    }

    // Simulate moving the portable drive to another PC / drive letter
    let drive_g = TempDir::new().unwrap();
    copy_dir_all(drive_e.path(), drive_g.path());
    drop(drive_e);

    let app_dir_g = drive_g.path().join("ChronoVault");
    let expected_photos_g = fs::canonicalize(drive_g.path().join("AllPhotos")).unwrap();
    let engine_g = VaultEngine::mount_with_link_only(&app_dir_g, true, true).unwrap();
    let st = engine_g.status().unwrap();
    assert_eq!(st.linked_folders.len(), 1);
    assert!(st.linked_folders[0].available);
    assert_eq!(
        PathBuf::from(&st.linked_folders[0].abs_path),
        expected_photos_g
    );

    // Search by tag and export from the relocated drive
    let tagged = engine_g
        .search_photos(&SearchQuery {
            include_tags: vec!["Summer".into()],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(tagged.total, 1);
    assert_eq!(tagged.items[0].file_name, "beach.jpg");

    let export_dir = TempDir::new().unwrap();
    let exp = engine_g
        .export_photos(&[tagged.items[0].id], &export_dir.path().to_string_lossy())
        .unwrap();
    assert_eq!(exp.exported_count, 1);
    assert!(export_dir.path().join("beach.jpg").exists());

    // Unlink removes index entries without deleting original files on disk
    engine_g.unlink_folder(&link_id).unwrap();
    let st_after = engine_g.status().unwrap();
    assert_eq!(st_after.total_photos, 0);
    assert!(st_after.linked_folders.is_empty());
    assert!(drive_g.path().join("AllPhotos/2024/Greece/beach.jpg").exists());
    assert!(drive_g
        .path()
        .join("AllPhotos/2025/Family/Birthdays/cake.jpg")
        .exists());
}

#[test]
fn v22_render_bounded_preview_jpeg_respects_max_dim() {
    let tmp = TempDir::new().unwrap();
    let src = tmp.path().join("wide.png");
    let buf = ImageBuffer::from_fn(2400, 1200, |x, y| {
        Rgb([
            (x % 256) as u8,
            (y % 256) as u8,
            ((x + y) % 256) as u8,
        ])
    });
    buf.save(&src).unwrap();

    let p800 = chronovault_engine::scanner::render_bounded_preview_jpeg(&src, 800)
        .expect("expected 800px JPEG preview");
    let img800 = image::load_from_memory(&p800).expect("valid 800px JPEG");
    assert!(img800.width() <= 800 && img800.height() <= 800);
    assert_eq!(img800.width(), 800);
    assert_eq!(img800.height(), 400);

    let p1800 = chronovault_engine::scanner::render_bounded_preview_jpeg(&src, 1800)
        .expect("expected 1800px JPEG preview");
    let img1800 = image::load_from_memory(&p1800).expect("valid 1800px JPEG");
    assert!(img1800.width() <= 1800 && img1800.height() <= 1800);
    assert_eq!(img1800.width(), 1800);
    assert_eq!(img1800.height(), 900);
}

#[test]
fn v25_purge_rejected_from_device_all_and_selected() {
    let tmp = TempDir::new().unwrap();
    let app_dir = tmp.path().join("ChronoVault");
    let photos_dir = tmp.path().join("MyPhotos");
    fs::create_dir_all(&app_dir).unwrap();
    fs::create_dir_all(&photos_dir).unwrap();
    write_test_jpeg(&photos_dir.join("keep.jpg"), 20, 80, 160);
    write_test_jpeg(&photos_dir.join("rej1.jpg"), 120, 40, 60);
    write_test_jpeg(&photos_dir.join("rej2.jpg"), 200, 140, 30);

    let engine = VaultEngine::mount_with_link_only(&app_dir, true, true).unwrap();
    let links = engine.link_folders(&[photos_dir.to_string_lossy().to_string()]).unwrap();
    assert_eq!(links.len(), 1);
    assert!(links[0].linked_at.is_some());

    engine.scan(false).unwrap();
    let all = engine.search_photos(&SearchQuery::default()).unwrap();
    let keep_id = all.items.iter().find(|p| p.file_name == "keep.jpg").unwrap().id;
    let rej1_id = all.items.iter().find(|p| p.file_name == "rej1.jpg").unwrap().id;
    let rej2_id = all.items.iter().find(|p| p.file_name == "rej2.jpg").unwrap().id;

    engine.set_photo_curation(&[rej1_id, rej2_id], Some(PhotoFlag::Reject), None, None).unwrap();
    assert!(engine.purge_rejected_from_device(None, false).is_err());

    // Selected purge ignores non-rejected keep_id and permanently removes rej1.jpg from disk
    let r1 = engine.purge_rejected_from_device(Some(&[rej1_id, keep_id]), true).unwrap();
    assert_eq!(r1.deleted_count, 1);
    assert!(!photos_dir.join("rej1.jpg").exists());
    assert!(photos_dir.join("rej2.jpg").exists());
    assert!(photos_dir.join("keep.jpg").exists());

    // Empty remaining rejected permanently
    let r2 = engine.purge_rejected_from_device(None, true).unwrap();
    assert_eq!(r2.deleted_count, 1);
    assert!(!photos_dir.join("rej2.jpg").exists());
    assert!(photos_dir.join("keep.jpg").exists());
    assert_eq!(engine.status().unwrap().total_photos, 1);
}

#[test]
fn min_size_bytes_and_list_months_work_accurately() {
    let temp = TempDir::new().unwrap();
    let app_dir = temp.path().join("app");
    let photos_dir = temp.path().join("photos");
    fs::create_dir_all(&app_dir).unwrap();
    fs::create_dir_all(&photos_dir).unwrap();

    write_test_jpeg(&photos_dir.join("small.jpg"), 10, 10, 15);
    write_test_jpeg(&photos_dir.join("large.jpg"), 210, 180, 95);

    let engine = VaultEngine::mount_with_link_only(&app_dir, true, true).unwrap();
    engine.link_folders(&[photos_dir.to_string_lossy().to_string()]).unwrap();
    engine.scan(false).unwrap();

    let all = engine
        .search_photos(&SearchQuery {
            sort_by: Some(chronovault_engine::models::SortOrder::SizeDesc),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(all.total, 2);
    assert!(all.items[0].size_bytes >= all.items[1].size_bytes);

    let threshold = all.items[1].size_bytes + 1;
    let filtered = engine
        .search_photos(&SearchQuery {
            min_size_bytes: Some(threshold),
            sort_by: Some(chronovault_engine::models::SortOrder::SizeDesc),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(filtered.total, 1);
    assert_eq!(filtered.items[0].id, all.items[0].id);

    engine
        .set_photo_curation(&[all.items[0].id], Some(PhotoFlag::Reject), None, None)
        .unwrap();
    let months = engine.list_months().unwrap();
    assert!(!months.is_empty());
    let total_count: u64 = months.iter().map(|m| m.count).sum();
    let total_rejected: u64 = months.iter().map(|m| m.rejected_count).sum();
    assert_eq!(total_count, 2);
    assert_eq!(total_rejected, 1);
}
