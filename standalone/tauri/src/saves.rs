// 存档进文件夹（docs/standalone.md §5.1、§19）：应用数据目录下的 board-games/，里面的路径、文件名、格式和 Cirra 的
// plugin-data\board-games\ 一样，两边能直接拷来拷去。页面那边（standalone/persist.ts 的 tauriStore）开窗时整个读一遍，
// 之后攒一批改动交过来写。
//
// 只碰 board-games/ 这一个文件夹：路径只收相对的、一节一节的普通名字（不收绝对路径、..、盘符），写之前再查一遍。
// 写的时候先写同目录的 .qiping-tmp，再换过去（写到一半关机不会留下半个 JSON）。

use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// 插件 id，不能改（存档按它放）。
pub const PLUGIN_DIR: &str = "board-games";
const TMP_SUFFIX: &str = ".qiping-tmp";

/// 读出来的一个文件：文字（存档都是 JSON）放 text，不是 UTF-8 的放 bytes。
#[derive(Serialize, Debug, PartialEq)]
pub struct SaveFile {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<Vec<u8>>,
}

/// 要写的一条：text / bytes 都没有就是删掉。
#[derive(Deserialize, Debug)]
pub struct Change {
    pub path: String,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub bytes: Option<Vec<u8>>,
}

/// 相对路径（/ 分隔）→ root 下面的路径；不对的路径（空、绝对、..、盘符）给 None。
pub fn resolve(root: &Path, rel: &str) -> Option<PathBuf> {
    if rel.is_empty() || rel.contains('\\') || rel.contains('\0') {
        return None;
    }
    let p = Path::new(rel);
    let mut out = root.to_path_buf();
    for c in p.components() {
        match c {
            Component::Normal(s) => out.push(s),
            _ => return None,
        }
    }
    if out == root {
        return None;
    }
    Some(out)
}

/// 整个文件夹读出来（不收写到一半的 .qiping-tmp）。文件夹还没有就是空的。
pub fn load_all(root: &Path) -> io::Result<Vec<SaveFile>> {
    let mut out = Vec::new();
    if root.is_dir() {
        walk(root, root, &mut out)?;
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<SaveFile>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let kind = entry.file_type()?;
        if kind.is_dir() {
            walk(root, &path, out)?;
        } else if kind.is_file() {
            let name = entry.file_name();
            if name.to_string_lossy().ends_with(TMP_SUFFIX) {
                continue;
            }
            let rel = path
                .strip_prefix(root)
                .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            let data = fs::read(&path)?;
            out.push(match String::from_utf8(data) {
                Ok(text) => SaveFile { path: rel, text: Some(text), bytes: None },
                Err(e) => SaveFile { path: rel, text: None, bytes: Some(e.into_bytes()) },
            });
        }
    }
    Ok(())
}

/// 一批改动按顺序写；有一条不对就停下报错（前面写了的算写了，Saver 会整批再来一遍，写同样的东西不碍事）。
pub fn write_all(root: &Path, changes: &[Change]) -> Result<(), String> {
    // 先把路径都查一遍，有不对的一条都不写
    let mut resolved = Vec::with_capacity(changes.len());
    for c in changes {
        match resolve(root, &c.path) {
            Some(p) => resolved.push(p),
            None => return Err(format!("存档路径不对：{}", c.path)),
        }
    }
    for (c, target) in changes.iter().zip(resolved) {
        let data: Option<&[u8]> = match (&c.text, &c.bytes) {
            (Some(t), _) => Some(t.as_bytes()),
            (None, Some(b)) => Some(b.as_slice()),
            (None, None) => None,
        };
        match data {
            Some(d) => write_atomic(&target, d).map_err(|e| format!("{}：{}", c.path, e))?,
            None => remove(root, &target).map_err(|e| format!("{}：{}", c.path, e))?,
        }
    }
    Ok(())
}

fn write_atomic(target: &Path, data: &[u8]) -> io::Result<()> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut tmp = target.as_os_str().to_owned();
    tmp.push(TMP_SUFFIX);
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, data)?;
    // Windows 上 rename 也会盖掉已有的（MoveFileExW + REPLACE_EXISTING）
    fs::rename(&tmp, target).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// 删一个文件（没有不算错）；删完顺手把空了的上层目录也删掉（到 root 为止），和内存文件系统里一样「目录跟着文件走」。
fn remove(root: &Path, target: &Path) -> io::Result<()> {
    match fs::remove_file(target) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    let mut dir = target.parent();
    while let Some(d) = dir {
        if d == root || !d.starts_with(root) || fs::remove_dir(d).is_err() {
            break;
        }
        dir = d.parent();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_root(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("qiping-saves-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&p);
        p.join(PLUGIN_DIR)
    }

    #[test]
    fn resolve_only_plain_relative_paths() {
        let root = Path::new("/data/board-games");
        assert_eq!(resolve(root, "stats.json"), Some(root.join("stats.json")));
        assert_eq!(resolve(root, "records/2026-11/a.json"), Some(root.join("records").join("2026-11").join("a.json")));
        for bad in ["", "/etc/passwd", "../x.json", "a/../../x", "a\\b.json", ".", "./"] {
            assert_eq!(resolve(root, bad), None, "{bad}");
        }
    }

    #[test]
    fn write_load_delete_roundtrip() {
        let root = tmp_root("rt");
        assert!(load_all(&root).unwrap().is_empty());
        write_all(
            &root,
            &[
                Change { path: "prefs.json".into(), text: Some("{\"v\":1}".into()), bytes: None },
                Change { path: "records/2026-11/a.json".into(), text: Some("中文".into()), bytes: None },
                Change { path: "pic.bin".into(), text: None, bytes: Some(vec![0xff, 0x00]) },
            ],
        )
        .unwrap();
        let all = load_all(&root).unwrap();
        assert_eq!(
            all,
            vec![
                SaveFile { path: "pic.bin".into(), text: None, bytes: Some(vec![0xff, 0x00]) },
                SaveFile { path: "prefs.json".into(), text: Some("{\"v\":1}".into()), bytes: None },
                SaveFile { path: "records/2026-11/a.json".into(), text: Some("中文".into()), bytes: None },
            ]
        );
        // 覆盖、删掉（没有的也不算错），空了的月份目录跟着删
        write_all(
            &root,
            &[
                Change { path: "prefs.json".into(), text: Some("{\"v\":2}".into()), bytes: None },
                Change { path: "records/2026-11/a.json".into(), text: None, bytes: None },
                Change { path: "nope.json".into(), text: None, bytes: None },
            ],
        )
        .unwrap();
        assert!(!root.join("records").exists());
        assert_eq!(fs::read_to_string(root.join("prefs.json")).unwrap(), "{\"v\":2}");
        // 写到一半的临时文件不读
        fs::write(root.join("x.json.qiping-tmp"), "half").unwrap();
        assert_eq!(load_all(&root).unwrap().len(), 2);
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[test]
    fn bad_path_writes_nothing() {
        let root = tmp_root("bad");
        let err = write_all(
            &root,
            &[
                Change { path: "ok.json".into(), text: Some("1".into()), bytes: None },
                Change { path: "../escape.json".into(), text: Some("1".into()), bytes: None },
            ],
        )
        .unwrap_err();
        assert!(err.contains("../escape.json"));
        assert!(!root.join("ok.json").exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }
}
