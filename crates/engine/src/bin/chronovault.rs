use std::path::PathBuf;

use chronovault_engine::models::{
    ColorLabel, PhotoFlag, PhotoStatus, SearchQuery, SortMode, TagMatchMode,
};
use chronovault_engine::VaultEngine;
use clap::{Parser, Subcommand, ValueEnum};

#[derive(Parser)]
#[command(name = "chronovault", version, about = "ChronoVault headless photo organization CLI (no editing)")]
struct Cli {
    /// Path to the vault root directory
    #[arg(long, default_value = ".")]
    vault: PathBuf,

    /// Mount in portable drive mode
    #[arg(long, default_value_t = true)]
    portable: bool,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Clone, ValueEnum)]
enum ModeArg {
    TagOnly,
    Move,
    Hybrid,
}

impl From<ModeArg> for SortMode {
    fn from(m: ModeArg) -> Self {
        match m {
            ModeArg::TagOnly => SortMode::TagOnly,
            ModeArg::Move => SortMode::Move,
            ModeArg::Hybrid => SortMode::Hybrid,
        }
    }
}

#[derive(Subcommand)]
enum Commands {
    /// Mount/initialize vault catalog and print status JSON
    Mount,
    /// Scan vault media recursively and compute sha256 + phash
    Scan {
        #[arg(long, default_value_t = false)]
        incremental: bool,
    },
    /// Search catalog using FTS5 and boolean tags
    Search {
        #[arg(long)]
        text: Option<String>,
        #[arg(long = "include-tag")]
        include_tags: Vec<String>,
        #[arg(long = "exclude-tag")]
        exclude_tags: Vec<String>,
        #[arg(long, default_value_t = false)]
        or_tags: bool,
        #[arg(long)]
        folder: Option<String>,
        #[arg(long)]
        status: Option<String>,
        #[arg(long, default_value_t = false)]
        untagged: bool,
    },
    /// Add/remove Gmail-style tags on one or more photo IDs
    Tag {
        #[arg(long = "id", required = true)]
        photo_ids: Vec<i64>,
        #[arg(long = "add")]
        add_tags: Vec<String>,
        #[arg(long = "remove")]
        remove_tags: Vec<String>,
        #[arg(long, default_value_t = false)]
        sync_xmp: bool,
    },
    /// Simulate auto-sort rules without mutating media files
    DryRun {
        #[arg(long, value_enum, default_value_t = ModeArg::Hybrid)]
        mode: ModeArg,
        #[arg(long = "rule")]
        rule_ids: Vec<String>,
    },
    /// Execute a previously generated dry-run plan atomically
    Apply {
        #[arg(long)]
        run_id: String,
        #[arg(long, default_value_t = false)]
        confirm_moves: bool,
    },
    /// Revert a committed sort or quarantine run via journal
    Undo {
        #[arg(long)]
        run_id: String,
    },
    /// Group exact sha256 duplicates and near-match phash clusters
    Dedupe {
        #[arg(long, default_value_t = 8)]
        threshold: u32,
    },
    /// Move selected photo IDs to quarantine folder
    Quarantine {
        #[arg(long = "id", required = true)]
        photo_ids: Vec<i64>,
        #[arg(long, default_value = "manual_duplicate_review")]
        reason: String,
    },
    /// Set Pick/Reject flag, 0-5 star rating, or color label on photo IDs
    Curate {
        #[arg(long = "id", required = true)]
        photo_ids: Vec<i64>,
        #[arg(long)]
        flag: Option<String>,
        #[arg(long)]
        rating: Option<u8>,
        #[arg(long)]
        color: Option<String>,
    },
    /// Safely copy files or folders into the vault and scan immediately
    Import {
        #[arg(long = "path", required = true)]
        paths: Vec<String>,
        #[arg(long)]
        subfolder: Option<String>,
    },
}

fn run() -> Result<serde_json::Value, chronovault_engine::error::IpcError> {
    let cli = Cli::parse();
    let engine = VaultEngine::mount(&cli.vault, cli.portable)?;
    let out = match cli.command {
        Commands::Mount => serde_json::to_value(engine.status()?)?,
        Commands::Scan { incremental } => serde_json::to_value(engine.scan(incremental)?)?,
        Commands::Search {
            text,
            include_tags,
            exclude_tags,
            or_tags,
            folder,
            status,
            untagged,
        } => {
            let status_enum = status.as_deref().map(PhotoStatus::from_db);
            let q = SearchQuery {
                text,
                include_tags,
                include_tags_mode: if or_tags {
                    TagMatchMode::Or
                } else {
                    TagMatchMode::And
                },
                exclude_tags,
                folder_prefix: folder,
                status: status_enum,
                untagged_only: untagged,
                ..Default::default()
            };
            serde_json::to_value(engine.search_photos(&q)?)?
        }
        Commands::Tag {
            photo_ids,
            add_tags,
            remove_tags,
            sync_xmp,
        } => serde_json::to_value(engine.set_photo_tags(
            &photo_ids,
            &add_tags,
            &remove_tags,
            sync_xmp,
        )?)?,
        Commands::DryRun { mode, rule_ids } => {
            let ids = if rule_ids.is_empty() {
                None
            } else {
                Some(rule_ids.as_slice())
            };
            serde_json::to_value(engine.run_dry_run(mode.into(), ids)?)?
        }
        Commands::Apply {
            run_id,
            confirm_moves,
        } => serde_json::to_value(engine.apply_sort_plan(&run_id, confirm_moves)?)?,
        Commands::Undo { run_id } => serde_json::to_value(engine.undo_last_run(&run_id)?)?,
        Commands::Dedupe { threshold } => {
            serde_json::to_value(engine.find_duplicates(threshold)?)?
        }
        Commands::Quarantine { photo_ids, reason } => {
            serde_json::to_value(engine.quarantine_photos(&photo_ids, &reason)?)?
        }
        Commands::Curate {
            photo_ids,
            flag,
            rating,
            color,
        } => {
            let f = flag.as_deref().map(PhotoFlag::from_db);
            let c = color.as_deref().map(ColorLabel::from_db);
            serde_json::to_value(engine.set_photo_curation(&photo_ids, f, rating, c)?)?
        }
        Commands::Import { paths, subfolder } => {
            serde_json::to_value(engine.import_media(
                &paths,
                subfolder.as_deref(),
                chronovault_engine::models::ImportMode::Copy,
            )?)?
        }
    };
    Ok(out)
}

fn main() {
    match run() {
        Ok(val) => {
            println!("{}", serde_json::to_string_pretty(&val).unwrap());
        }
        Err(err) => {
            eprintln!("{}", serde_json::to_string_pretty(&err).unwrap());
            std::process::exit(1);
        }
    }
}
