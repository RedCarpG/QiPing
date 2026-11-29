// 导出弹「另存为」（docs/standalone.md §19）：存档、棋谱、棋谱本导出时，页面把要存的文件（名字 + 内容）交过来，
// 这边弹系统的对话框，写到你选的地方。对话框只在 Rust 这边叫，页面叫不了对话框、也给不了路径：
// 写的地方只能是这一次对话框里选的那个文件（一个文件时）或那个文件夹里、用插件给的文件名（几个文件时）。

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Deserialize, Debug)]
pub struct OutFile {
    pub name: String,
    pub text: String,
}

/// 上次存到哪个文件夹：应用配置目录下的这个小文件（一行，就是那个文件夹的路径）。不放 board-games/（那是和 Cirra 通用的存档）。
pub const LAST_DIR_FILE: &str = "last-export-dir.txt";

/// 上次存到的文件夹；没记过、读不出来、那个文件夹没了，给 None（从「文档」开始）。
pub fn remembered_dir(memo: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(memo).ok()?;
    let dir = PathBuf::from(text.trim());
    (!text.trim().is_empty() && dir.is_absolute() && dir.is_dir()).then_some(dir)
}

/// 记下这次存到的文件夹（配置目录没有就建）。
pub fn remember_dir(memo: &Path, dir: &Path) -> std::io::Result<()> {
    if let Some(parent) = memo.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(memo, dir.to_string_lossy().as_bytes())
}

/// 存好了：在哪个文件夹、实际的文件名（一个文件时你可能在对话框里改了名）。
#[derive(Serialize, Debug, PartialEq)]
pub struct Saved {
    pub dir: String,
    pub names: Vec<String>,
}

/// 插件给的文件名只收一节普通的名字（不带 / \ ..），免得写出那个文件夹。
pub fn plain_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', '\0', ':'])
}

/// 对话框的「保存类型」：照扩展名。
pub fn filter_of(name: &str) -> (&'static str, Vec<&str>) {
    let ext = Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("");
    let label = match ext {
        "json" => "棋枰存档",
        "sgf" => "SGF 棋谱",
        "pgn" => "PGN 棋谱",
        "md" => "Markdown",
        "txt" => "文本",
        _ => "文件",
    };
    (label, vec![ext])
}

/// 一个文件：写到选的那个路径。
pub fn write_one(path: &Path, text: &str) -> Result<Saved, String> {
    fs::write(path, text).map_err(|e| format!("{}：{e}", path.display()))?;
    Ok(Saved {
        dir: path.parent().map(|p| p.display().to_string()).unwrap_or_default(),
        names: vec![path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()],
    })
}

/// 几个文件：写进选的那个文件夹，文件名照插件给的。
pub fn write_into(dir: &Path, files: &[OutFile]) -> Result<Saved, String> {
    if let Some(bad) = files.iter().find(|f| !plain_name(&f.name)) {
        return Err(format!("文件名不对：{}", bad.name));
    }
    for f in files {
        let p: PathBuf = dir.join(&f.name);
        fs::write(&p, &f.text).map_err(|e| format!("{}：{e}", p.display()))?;
    }
    Ok(Saved { dir: dir.display().to_string(), names: files.iter().map(|f| f.name.clone()).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_filters() {
        assert!(plain_name("棋枰存档-2026-11-27.json"));
        for bad in ["", ".", "..", "a/b.txt", "..\\x", "C:x", "a\0"] {
            assert!(!plain_name(bad), "{bad}");
        }
        assert_eq!(filter_of("x.sgf"), ("SGF 棋谱", vec!["sgf"]));
        assert_eq!(filter_of("棋枰存档.json").0, "棋枰存档");
    }

    #[test]
    fn write_one_and_into() {
        let dir = std::env::temp_dir().join(format!("qiping-export-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let saved = write_one(&dir.join("改了名.sgf"), "(;GM[1])").unwrap();
        assert_eq!(saved, Saved { dir: dir.display().to_string(), names: vec!["改了名.sgf".into()] });
        assert_eq!(fs::read_to_string(dir.join("改了名.sgf")).unwrap(), "(;GM[1])");
        let files = vec![OutFile { name: "a.pgn".into(), text: "1".into() }, OutFile { name: "a.txt".into(), text: "2".into() }];
        assert_eq!(write_into(&dir, &files).unwrap().names, vec!["a.pgn", "a.txt"]);
        assert_eq!(fs::read_to_string(dir.join("a.txt")).unwrap(), "2");
        let bad = vec![OutFile { name: "../x.txt".into(), text: "1".into() }];
        assert!(write_into(&dir, &bad).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn remembers_last_folder() {
        let base = std::env::temp_dir().join(format!("qiping-export-memo-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let memo = base.join("config").join(LAST_DIR_FILE);
        let folder = base.join("棋谱");
        fs::create_dir_all(&folder).unwrap();
        // 没记过
        assert_eq!(remembered_dir(&memo), None);
        // 记下（配置目录还没有也建得出来），下次从这里开始
        remember_dir(&memo, &folder).unwrap();
        assert_eq!(remembered_dir(&memo), Some(folder.clone()));
        // 那个文件夹没了：不用它
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(remembered_dir(&memo), None);
        // 记的不像个路径：不用
        fs::write(&memo, "  ").unwrap();
        assert_eq!(remembered_dir(&memo), None);
        fs::write(&memo, "relative/dir").unwrap();
        assert_eq!(remembered_dir(&memo), None);
        let _ = fs::remove_dir_all(&base);
    }
}
