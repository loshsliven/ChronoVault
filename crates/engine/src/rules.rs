use std::collections::HashSet;
use std::fs;
use std::path::Path;

use regex::Regex;
use serde_json::Value;

use crate::error::{EngineResult, IpcError};
use crate::models::{
    DryRunConflict, DryRunMoveItem, PhotoRecord, RuleCondition, RuleConfigFile, RuleDefinition,
    SortMode,
};
use crate::paths::{resolve_case_insensitive_collision, sanitize_windows_rel_path, split_stem_ext};

pub const DEFAULT_RULES_JSON: &str = include_str!("../../../config/rules.example.json");

pub fn load_rules(vault_root: &Path) -> EngineResult<RuleConfigFile> {
    let vault_rules = vault_root.join("vault").join("rules.json");
    if vault_rules.exists() {
        let raw = fs::read_to_string(&vault_rules)?;
        let parsed: RuleConfigFile = serde_json::from_str(&raw)?;
        return Ok(parsed);
    }
    let config_rules = vault_root.join("config").join("rules.example.json");
    if config_rules.exists() {
        let raw = fs::read_to_string(&config_rules)?;
        let parsed: RuleConfigFile = serde_json::from_str(&raw)?;
        return Ok(parsed);
    }
    let parsed: RuleConfigFile = serde_json::from_str(DEFAULT_RULES_JSON)?;
    Ok(parsed)
}

pub fn save_rules(
    vault_root: &Path,
    config: &RuleConfigFile,
    read_only: bool,
) -> EngineResult<RuleConfigFile> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot save rules on a read-only vault mount.",
        ));
    }
    let vault_dir = vault_root.join("vault");
    fs::create_dir_all(&vault_dir)?;
    let path = vault_dir.join("rules.json");
    fs::write(path, serde_json::to_string_pretty(config)?)?;
    Ok(config.clone())
}

fn extract_year_month_day(photo: &PhotoRecord) -> (String, String, String) {
    if let Some(ref ts) = photo.taken_at {
        if ts.len() >= 10 {
            let yyyy = &ts[0..4];
            let mm = &ts[5..7];
            let dd = &ts[8..10];
            if yyyy.chars().all(|c| c.is_ascii_digit())
                && mm.chars().all(|c| c.is_ascii_digit())
                && dd.chars().all(|c| c.is_ascii_digit())
            {
                return (yyyy.to_string(), mm.to_string(), dd.to_string());
            }
        }
    }
    // Fallback regex on filename
    if let Ok(re) = Regex::new(r"(20\d{2})[_-](0[1-9]|1[0-2])(?:[_-](0[1-9]|[12]\d|3[01]))?") {
        if let Some(caps) = re.captures(&photo.file_name) {
            return (
                caps[1].to_string(),
                caps[2].to_string(),
                caps.get(3).map(|m| m.as_str()).unwrap_or("01").to_string(),
            );
        }
    }
    ("0000".to_string(), "00".to_string(), "00".to_string())
}

fn evaluate_condition(cond: &RuleCondition, photo: &PhotoRecord) -> EngineResult<bool> {
    let (yyyy, mm, _dd) = extract_year_month_day(photo);
    let field_val: Value = match cond.field.as_str() {
        "filename" => Value::String(photo.file_name.clone()),
        "rel_path" => Value::String(photo.rel_path.clone()),
        "ext" => Value::String(photo.ext.clone()),
        "taken_year" => Value::Number(yyyy.parse::<i64>().unwrap_or(0).into()),
        "taken_month" => Value::Number(mm.parse::<i64>().unwrap_or(0).into()),
        "size_bytes" => Value::Number((photo.size_bytes as i64).into()),
        "status" => Value::String(photo.status.as_str().to_string()),
        "auto_category" => Value::String(photo.auto_category.as_str().to_string()),
        "is_blurry" => Value::Bool(photo.is_blurry),
        "is_dark" => Value::Bool(photo.is_dark),
        "rating" => Value::Number((photo.rating as i64).into()),
        "flag" => Value::String(photo.flag.as_str().to_string()),
        "color_label" => Value::String(photo.color_label.as_str().to_string()),
        "orientation" => {
            let orient = match (photo.width, photo.height) {
                (Some(w), Some(h)) if h > 0 => {
                    let ratio = w as f64 / h as f64;
                    if ratio >= 2.1 {
                        "panorama"
                    } else if ratio > 1.05 {
                        "landscape"
                    } else if ratio < 0.95 {
                        "portrait"
                    } else {
                        "square"
                    }
                }
                _ => "unknown",
            };
            Value::String(orient.to_string())
        }
        "tag" => {
            let target = cond.value.as_str().unwrap_or("");
            let has = photo
                .tags
                .iter()
                .any(|t| t.eq_ignore_ascii_case(target));
            return Ok(match cond.op.as_str() {
                "neq" => !has,
                _ => has,
            });
        }
        other => {
            return Err(IpcError::invalid_rule(format!(
                "Unsupported rule condition field '{other}'"
            )))
        }
    };

    match cond.op.as_str() {
        "regex" => {
            let pattern = cond.value.as_str().ok_or_else(|| {
                IpcError::invalid_rule("Rule regex condition value must be a string")
            })?;
            let re = Regex::new(pattern).map_err(|e| {
                IpcError::invalid_rule(format!("Invalid regex '{pattern}': {e}"))
            })?;
            Ok(re.is_match(field_val.as_str().unwrap_or("")))
        }
        "eq" => match (&field_val, &cond.value) {
            (Value::Number(a), Value::Number(b)) => Ok(a.as_i64() == b.as_i64()),
            (Value::String(a), Value::String(b)) => Ok(a.eq_ignore_ascii_case(b)),
            _ => Ok(field_val == cond.value),
        },
        "neq" => match (&field_val, &cond.value) {
            (Value::Number(a), Value::Number(b)) => Ok(a.as_i64() != b.as_i64()),
            (Value::String(a), Value::String(b)) => Ok(!a.eq_ignore_ascii_case(b)),
            _ => Ok(field_val != cond.value),
        },
        "contains" => {
            let needle = cond.value.as_str().unwrap_or("").to_ascii_lowercase();
            Ok(field_val
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase()
                .contains(&needle))
        }
        "starts_with" => {
            let needle = cond.value.as_str().unwrap_or("").to_ascii_lowercase();
            Ok(field_val
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase()
                .starts_with(&needle))
        }
        "gt" => Ok(field_val.as_i64().unwrap_or(0) > cond.value.as_i64().unwrap_or(0)),
        "lt" => Ok(field_val.as_i64().unwrap_or(0) < cond.value.as_i64().unwrap_or(0)),
        "in" => {
            let arr = cond.value.as_array().ok_or_else(|| {
                IpcError::invalid_rule("Rule 'in' condition value must be an array")
            })?;
            Ok(arr.iter().any(|item| match (&field_val, item) {
                (Value::String(a), Value::String(b)) => a.eq_ignore_ascii_case(b),
                (Value::Number(a), Value::Number(b)) => a.as_i64() == b.as_i64(),
                _ => &field_val == item,
            }))
        }
        other => Err(IpcError::invalid_rule(format!(
            "Unsupported rule operator '{other}'"
        ))),
    }
}

pub fn rule_matches(rule: &RuleDefinition, photo: &PhotoRecord) -> EngineResult<bool> {
    if !rule.enabled {
        return Ok(false);
    }
    if rule.conditions.all.is_empty() && rule.conditions.any.is_empty() {
        return Ok(false);
    }
    for cond in &rule.conditions.all {
        if !evaluate_condition(cond, photo)? {
            return Ok(false);
        }
    }
    if !rule.conditions.any.is_empty() {
        let mut any_ok = false;
        for cond in &rule.conditions.any {
            if evaluate_condition(cond, photo)? {
                any_ok = true;
                break;
            }
        }
        if !any_ok {
            return Ok(false);
        }
    }
    Ok(true)
}

fn expand_template(
    media_root: &str,
    template: &str,
    photo: &PhotoRecord,
    add_tags: &[String],
) -> String {
    let (yyyy, mm, dd) = extract_year_month_day(photo);
    let (stem, ext) = split_stem_ext(&photo.file_name);
    let primary_tag = add_tags
        .first()
        .or_else(|| photo.tags.first())
        .map(String::as_str)
        .unwrap_or("Unsorted");

    let rendered = template
        .replace("{yyyy}", &yyyy)
        .replace("{mm}", &mm)
        .replace("{dd}", &dd)
        .replace("{primary_tag}", primary_tag)
        .replace("{filename}", &photo.file_name)
        .replace("{stem}", stem)
        .replace("{ext}", ext.trim_start_matches('.'));

    let root = media_root.trim_matches('/');
    let joined = if root.is_empty() {
        rendered
    } else {
        format!("{root}/{}", rendered.trim_start_matches('/'))
    };
    sanitize_windows_rel_path(&joined)
}

pub fn build_dry_run_plan(
    config: &RuleConfigFile,
    photos: &[PhotoRecord],
    mode: SortMode,
    rule_ids: Option<&[String]>,
) -> EngineResult<(Vec<DryRunMoveItem>, Vec<DryRunConflict>)> {
    let mut rules: Vec<&RuleDefinition> = config
        .rules
        .iter()
        .filter(|r| {
            if !r.enabled {
                return false;
            }
            if let Some(ids) = rule_ids {
                if !ids.is_empty() && !ids.iter().any(|id| id == &r.id) {
                    return false;
                }
            }
            true
        })
        .collect();
    rules.sort_by_key(|r| r.priority);

    // Seed case-insensitive occupied paths with all existing non-missing photos
    let mut occupied_lower: HashSet<String> = photos
        .iter()
        .filter(|p| p.status != crate::models::PhotoStatus::Missing)
        .map(|p| p.rel_path.to_lowercase())
        .collect();

    let mut moves = Vec::new();
    let mut conflicts = Vec::new();

    for photo in photos {
        if photo.status != crate::models::PhotoStatus::Active {
            continue;
        }
        let matched = rules.iter().find_map(|rule| match rule_matches(rule, photo) {
            Ok(true) => Some(Ok(*rule)),
            Ok(false) => None,
            Err(e) => Some(Err(e)),
        });

        let rule = match matched {
            Some(Ok(r)) => r,
            Some(Err(err)) => {
                conflicts.push(DryRunConflict {
                    rel_path: photo.rel_path.clone(),
                    reason: err.message,
                });
                continue;
            }
            None => continue,
        };

        let existing_lower: HashSet<String> =
            photo.tags.iter().map(|t| t.to_ascii_lowercase()).collect();
        let add_tags: Vec<String> = match mode {
            SortMode::Move => Vec::new(),
            SortMode::TagOnly | SortMode::Hybrid => rule
                .actions
                .add_tags
                .iter()
                .filter(|t| !existing_lower.contains(&t.to_ascii_lowercase()))
                .cloned()
                .collect(),
        };

        let set_color = match mode {
            SortMode::Move => None,
            SortMode::TagOnly | SortMode::Hybrid => rule
                .actions
                .set_color
                .filter(|&c| c != photo.color_label),
        };
        let set_flag = match mode {
            SortMode::Move => None,
            SortMode::TagOnly | SortMode::Hybrid => rule
                .actions
                .set_flag
                .filter(|&f| f != photo.flag),
        };
        let set_rating = match mode {
            SortMode::Move => None,
            SortMode::TagOnly | SortMode::Hybrid => rule
                .actions
                .set_rating
                .filter(|&r| r != photo.rating),
        };

        let mut to_rel_path = photo.rel_path.clone();
        let mut collision_resolved = false;

        if matches!(mode, SortMode::Move | SortMode::Hybrid) {
            if let Some(ref tpl) = rule.actions.move_template {
                if !tpl.trim().is_empty() {
                    let desired = expand_template(
                        &config.vault_relative_media_root,
                        tpl,
                        photo,
                        &rule.actions.add_tags,
                    );
                    if desired.to_lowercase() != photo.rel_path.to_lowercase() {
                        let (resolved, collided) = resolve_case_insensitive_collision(
                            &desired,
                            &occupied_lower,
                            &photo.sha256,
                            &rule.actions.on_collision,
                        );
                        occupied_lower.remove(&photo.rel_path.to_lowercase());
                        occupied_lower.insert(resolved.to_lowercase());
                        to_rel_path = resolved;
                        collision_resolved = collided;
                    }
                }
            }
        }

        if to_rel_path == photo.rel_path
            && add_tags.is_empty()
            && set_color.is_none()
            && set_flag.is_none()
            && set_rating.is_none()
        {
            continue;
        }

        moves.push(DryRunMoveItem {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path,
            add_tags,
            set_color,
            set_flag,
            set_rating,
            collision_resolved,
            rule_id: Some(rule.id.clone()),
        });
    }

    Ok((moves, conflicts))
}
