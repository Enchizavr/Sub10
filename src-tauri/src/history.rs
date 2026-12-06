use crate::settings::app_data_dir;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_HISTORY_ITEMS: usize = 50;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportHistoryItem {
    pub id: String,
    pub source_name: String,
    pub output_path: String,
    pub size_bytes: u64,
    pub duration_secs: f64,
    pub preset: String,
    pub aspect: String,
    pub encoder_used: String,
    pub created_ms: u64,
    #[serde(default = "default_true")]
    pub exists: bool,
}

pub fn history_file_path() -> PathBuf {
    app_data_dir().join("history.json")
}

pub fn load_history_from_path(path: &Path) -> Vec<ExportHistoryItem> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(mut items) = serde_json::from_str::<Vec<ExportHistoryItem>>(&raw) else {
        return Vec::new();
    };
    for item in &mut items {
        item.exists = Path::new(&item.output_path).exists();
    }
    items
}

pub fn save_history_to_path(path: &Path, items: &[ExportHistoryItem]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create history dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(items)
        .map_err(|e| format!("Failed to serialize history: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write history: {e}"))
}

pub fn load_history() -> Vec<ExportHistoryItem> {
    load_history_from_path(&history_file_path())
}

pub fn append_history_at(
    path: &Path,
    mut item: ExportHistoryItem,
) -> Result<Vec<ExportHistoryItem>, String> {
    item.exists = Path::new(&item.output_path).exists();
    let mut items = load_history_from_path(path);
    items.retain(|existing| existing.output_path != item.output_path);
    items.insert(0, item);
    items.truncate(MAX_HISTORY_ITEMS);
    save_history_to_path(path, &items)?;
    Ok(items)
}

pub fn append_history(item: ExportHistoryItem) -> Result<Vec<ExportHistoryItem>, String> {
    append_history_at(&history_file_path(), item)
}

pub fn remove_history_item_at(path: &Path, id: &str) -> Result<Vec<ExportHistoryItem>, String> {
    let mut items = load_history_from_path(path);
    items.retain(|item| item.id != id);
    save_history_to_path(path, &items)?;
    Ok(items)
}

pub fn remove_history_item(id: &str) -> Result<Vec<ExportHistoryItem>, String> {
    remove_history_item_at(&history_file_path(), id)
}

pub fn clear_history() -> Result<(), String> {
    let path = history_file_path();
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to clear history: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_item(idx: usize, out_path: &str) -> ExportHistoryItem {
        ExportHistoryItem {
            id: format!("id_{idx}"),
            source_name: format!("clip_{idx}.mp4"),
            output_path: out_path.to_string(),
            size_bytes: 5_000_000 + idx as u64,
            duration_secs: 12.5,
            preset: "discord_10mb".to_string(),
            aspect: "original".to_string(),
            encoder_used: "NVENC".to_string(),
            created_ms: 1_700_000_000_000 + idx as u64,
            exists: true,
        }
    }

    #[test]
    fn test_history_roundtrip_and_cap() {
        let dir = std::env::temp_dir().join(format!("sub10_hist_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let hist_path = dir.join("history.json");
        let existing_file = dir.join("real.mp4");
        fs::write(&existing_file, b"mp4").unwrap();

        for i in 0..55 {
            let p = if i == 54 {
                existing_file.to_string_lossy().to_string()
            } else {
                dir.join(format!("missing_{i}.mp4"))
                    .to_string_lossy()
                    .to_string()
            };
            append_history_at(&hist_path, dummy_item(i, &p)).unwrap();
        }

        let loaded = load_history_from_path(&hist_path);
        assert_eq!(loaded.len(), 50);
        assert_eq!(loaded[0].id, "id_54");
        assert!(loaded[0].exists);
        assert!(!loaded[1].exists);

        let after_remove = remove_history_item_at(&hist_path, "id_54").unwrap();
        assert_eq!(after_remove.len(), 49);
        assert_eq!(after_remove[0].id, "id_53");

        let _ = fs::remove_dir_all(&dir);
    }
}
