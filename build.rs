fn main() {
    // 아이콘이나 설정이 바뀌면 다시 빌드되도록 합니다.
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=ui");
    tauri_build::build()
}
