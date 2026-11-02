fn main() { println!("cargo:rerun-if-env-changed=AVELLO_API_ORIGIN"); tauri_build::build() }
