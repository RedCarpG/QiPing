fn main() {
    // 自己写的命令：存档进文件夹（两个）、导出弹另存为；capabilities/default.json 里只许主窗口叫它们
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["saves_load", "saves_write", "export_save"])),
    )
    .expect("tauri-build 失败");
}
