// 棋枰单独运行的桌面版（docs/standalone.md §6 第 6 步、§19）。壳只管这几样：开一个窗（页面是 standalone-dist/）、
// 存档读写应用数据目录下的 board-games/（saves.rs）、导出弹「另存为」（export.rs）、只开一个窗口（第二次双击把开着的拉到前面）。
// 别的都在页面里（standalone/window.ts、backend.ts）。拖窗、关窗走 Tauri 自带的窗口命令（capabilities/default.json 里只开了这几样）。

// 发行版在 Windows 上不带黑框
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod export;
mod saves;

use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

fn saves_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join(saves::PLUGIN_DIR))
        .map_err(|e| format!("找不到应用数据目录：{e}"))
}

/// 整个存档文件夹读出来（开窗时一次）。
#[tauri::command]
async fn saves_load(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let root = saves_root(&app)?;
    let files = saves::load_all(&root).map_err(|e| format!("存档文件夹读不出来（{}）：{e}", root.display()))?;
    Ok(serde_json::json!({ "dir": root.display().to_string(), "files": files }))
}

/// 一批改动写进去。
#[tauri::command]
async fn saves_write(app: tauri::AppHandle, changes: Vec<saves::Change>) -> Result<(), String> {
    let root = saves_root(&app)?;
    saves::write_all(&root, &changes)
}

/// 导出：弹「另存为」写到你选的地方。一个文件选文件（默认文件名照插件给的），几个文件选文件夹（文件名照插件给的）。
/// 取消了给 null（页面写「没存」）。从上次存到的文件夹开始（export::remembered_dir），没有或找不到了从「文档」开始（再没有就家目录）。
#[tauri::command]
async fn export_save(app: tauri::AppHandle, files: Vec<export::OutFile>) -> Result<Option<export::Saved>, String> {
    if files.is_empty() {
        return Ok(None);
    }
    // 上次存到哪记在桌面版自己的配置目录里（不进 board-games/：那是和 Cirra 通用的存档）
    let memo = app.path().app_config_dir().ok().map(|d| d.join(export::LAST_DIR_FILE));
    let mut dialog = app.dialog().file();
    let start = memo
        .as_deref()
        .and_then(export::remembered_dir)
        .or_else(|| app.path().document_dir().ok())
        .or_else(|| app.path().home_dir().ok());
    if let Some(start) = start {
        dialog = dialog.set_directory(start);
    }
    let saved = if let [one] = files.as_slice() {
        let (label, exts) = export::filter_of(&one.name);
        let picked = dialog.set_file_name(&one.name).add_filter(label, &exts).blocking_save_file();
        let Some(path) = picked else { return Ok(None) };
        let path = path.into_path().map_err(|e| format!("选的位置用不了：{e}"))?;
        export::write_one(&path, &one.text)?
    } else {
        let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
        let picked = dialog.set_title(format!("存到哪个文件夹：{}", names.join("、"))).blocking_pick_folder();
        let Some(dir) = picked else { return Ok(None) };
        let dir = dir.into_path().map_err(|e| format!("选的文件夹用不了：{e}"))?;
        export::write_into(&dir, &files)?
    };
    // 记不下来不碍事：下次从「文档」开始
    if let Some(memo) = memo {
        let _ = export::remember_dir(&memo, std::path::Path::new(&saved.dir));
    }
    Ok(Some(saved))
}

fn main() {
    tauri::Builder::default()
        // 要排第一个：第二个进程起来先问一下已经开着的，有就把它拉到前面、自己退出
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![saves_load, saves_write, export_save])
        .run(tauri::generate_context!())
        .expect("棋枰起不来");
}
