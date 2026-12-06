use std::io::{Read,Write};
use atto_compiler::callable_metadata_syntax_v1::{compile_closed_scalar,compile_closed_scalar_js};
fn main() {
    let mut source=String::new();
    std::io::stdin().read_to_string(&mut source).expect("source input");
    let result=match std::env::args().nth(1).as_deref() {
        Some("wasm")=>compile_closed_scalar(&source),
        Some("esm")=>compile_closed_scalar_js(&source).map(String::into_bytes),
        _=>std::process::exit(3),
    };
    match result {
        Ok(bytes)=>std::io::stdout().write_all(&bytes).expect("artifact output"),
        Err(diagnostic)=>{eprintln!("{diagnostic:?}");std::process::exit(2);}
    }
}
