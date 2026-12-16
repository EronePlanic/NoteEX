// Note3D 배치 정보입니다. (카드 위치·크기·그룹)
// 노트 폴더의 .noteex/space.json 에 저장되므로 깃허브 동기화로 다른 PC와 함께 씁니다.
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

fn file(root: &Path) -> PathBuf { root.join(".noteex").join("space.json") }

pub fn load(root: &Path) -> Value {
    fs::read_to_string(file(root)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| Value::Object(Map::new()))
}

pub fn save(root: &Path, v: &Value) -> Result<(), String> {
    let f = file(root);
    if let Some(d) = f.parent() { fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    fs::write(&f, serde_json::to_string_pretty(v).unwrap_or_default()).map_err(|e| format!("배치를 저장하지 못했습니다: {e}"))
}

fn fix(rel: &str, old: &str, new: &str) -> Option<String> {
    if rel == old { Some(new.to_string()) } else { rel.strip_prefix(&format!("{old}/")).map(|r| format!("{new}/{r}")) }
}

/// 노트 이름이 바뀌면 저장된 위치·크기·그룹의 경로도 함께 바꿉니다.
pub fn rename(root: &Path, old: &str, new: &str) {
    if !file(root).exists() { return; }
    let mut v = load(root);
    for key in ["pos", "scale"] {
        if let Some(Value::Object(m)) = v.get_mut(key) {
            let moved: Vec<(String, String, Value)> = m.iter().filter_map(|(k, val)| fix(k, old, new).map(|nk| (k.clone(), nk, val.clone()))).collect();
            for (k, _, _) in &moved { m.remove(k); }
            for (_, nk, val) in moved { m.insert(nk, val); }
        }
    }
    if let Some(Value::Array(groups)) = v.get_mut("groups") {
        for g in groups.iter_mut() {
            if let Some(Value::Array(ms)) = g.get_mut("members") {
                for m in ms.iter_mut() { if let Some(s) = m.as_str() { if let Some(n) = fix(s, old, new) { *m = Value::String(n); } } }
            }
        }
    }
    let _ = save(root, &v);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rename_keys() {
        let root = std::env::temp_dir().join(format!("noteex-space-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        save(&root, &serde_json::json!({"pos": {"A": [1,2,3], "A/b": [4,5,6], "AB": [0,0,0]}, "scale": {"A/b": 2}, "groups": [{"id": "g", "members": ["A/b", "C"]}]})).unwrap();
        rename(&root, "A", "Z");
        let v = load(&root);
        assert!(v["pos"].get("Z").is_some() && v["pos"].get("Z/b").is_some() && v["pos"].get("AB").is_some() && v["pos"].get("A").is_none());
        assert_eq!(v["scale"]["Z/b"], 2);
        assert_eq!(v["groups"][0]["members"][0], "Z/b");
        let _ = fs::remove_dir_all(&root);
    }
}
