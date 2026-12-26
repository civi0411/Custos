//! Byte-offset ACK stream keeper (`custos-worker keep`) & remote recipe runner (`custos-worker execute-recipe`).

use custos_protocol::keeper::{
    frame_kind, read_keeper_frame, write_keeper_frame, KeeperControl, KeeperEndpoint, KeeperExit,
    KeeperHello, KeeperRetain, KeeperSpec, KeeperWelcome, KEEPER_ENDPOINT_FILE, KEEPER_EXIT_FILE,
    KEEPER_PROTOCOL, KEEPER_SPEC_FILE,
};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

struct OutputBuffer {
    base_offset: u64,
    bytes: VecDeque<u8>,
    retain: KeeperRetain,
    exited: Option<KeeperExit>,
}

impl OutputBuffer {
    fn new(retain: KeeperRetain) -> Self {
        Self {
            base_offset: 0,
            bytes: VecDeque::new(),
            retain,
            exited: None,
        }
    }

    fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend(chunk);
        let cap = match self.retain {
            KeeperRetain::Tail { bytes: cap } | KeeperRetain::Unacked { limit: cap } => {
                cap as usize
            }
        };
        if cap > 0 && self.bytes.len() > cap {
            let drop_n = self.bytes.len() - cap;
            self.bytes.drain(..drop_n);
            self.base_offset += drop_n as u64;
        }
    }

    fn ack(&mut self, ack_offset: u64) {
        if ack_offset > self.base_offset {
            let drop_n = (ack_offset - self.base_offset).min(self.bytes.len() as u64) as usize;
            self.bytes.drain(..drop_n);
            self.base_offset += drop_n as u64;
        }
    }

    fn next_offset(&self) -> u64 {
        self.base_offset + self.bytes.len() as u64
    }

    fn slice_from(&self, from: u64) -> (u64, Vec<u8>) {
        let start = from.max(self.base_offset);
        let idx = (start - self.base_offset) as usize;
        let data: Vec<u8> = self.bytes.iter().skip(idx).copied().collect();
        (start, data)
    }
}

const ALLOWED_EXEC_PROGRAMS: &[&str] = &[
    "python",
    "python3",
    "uv",
    "node",
    "npm",
    "npx",
    "cargo",
    "/usr/bin/python3",
];

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn validate_program_allowlist(program: &str) -> Result<(), Box<dyn std::error::Error>> {
    let base = Path::new(program)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if program.is_empty()
        || program.contains('\0')
        || !(ALLOWED_EXEC_PROGRAMS.contains(&program) || ALLOWED_EXEC_PROGRAMS.contains(&base))
    {
        return Err(format!("Disallowed executable program '{program}'").into());
    }
    Ok(())
}

fn hash_file_blake3(path: &Path) -> Result<String, Box<dyn std::error::Error>> {
    let bytes = fs::read(path)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn verify_frozen_digests(
    run_dir: &Path,
    frozen: &std::collections::BTreeMap<String, String>,
) -> Result<(), Box<dyn std::error::Error>> {
    for (rel, expected_hash) in frozen {
        let p = Path::new(rel);
        if p.is_absolute()
            || p.components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(format!("Invalid frozen_control path '{rel}'").into());
        }
        let full = run_dir.join(p);
        let meta = fs::symlink_metadata(&full)
            .map_err(|e| format!("Frozen control file missing/unreadable '{rel}': {e}"))?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(format!("Frozen control path must be a regular file '{rel}'").into());
        }
        let actual = hash_file_blake3(&full)
            .map_err(|e| format!("Frozen control file missing/unreadable '{rel}': {e}"))?;
        if !actual.eq_ignore_ascii_case(expected_hash) {
            return Err(format!(
                "Frozen control file tampered '{rel}': expected {expected_hash}, got {actual}"
            )
            .into());
        }
    }
    Ok(())
}

pub fn run_keeper(keep_dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let spec_raw = fs::read_to_string(keep_dir.join(KEEPER_SPEC_FILE))?;
    let spec: KeeperSpec = serde_json::from_str(&spec_raw)?;
    validate_program_allowlist(&spec.program)?;

    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args)
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for key in ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TERM"] {
        if let Ok(val) = std::env::var(key) {
            cmd.env(key, val);
        }
    }
    if let Some(ref cwd) = spec.cwd {
        cmd.current_dir(cwd);
    }

    let mut child = cmd.spawn()?;
    let child_pid = child.id();
    let mut child_stdin = child.stdin.take();
    let mut child_stdout = child.stdout.take();
    let mut child_stderr = child.stderr.take();

    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    let endpoint = KeeperEndpoint {
        protocol: KEEPER_PROTOCOL,
        port,
        token: spec.token.clone(),
        keeper_pid: std::process::id(),
        child_pid,
        process_start_time: Some(chrono::Utc::now().timestamp()),
        uds_path: None,
    };
    let endpoint_path = keep_dir.join(KEEPER_ENDPOINT_FILE);
    let endpoint_bytes = serde_json::to_vec_pretty(&endpoint)?;
    let mut ep_opts = OpenOptions::new();
    ep_opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        ep_opts.mode(0o600);
    }
    ep_opts.open(&endpoint_path)?.write_all(&endpoint_bytes)?;

    let buf = Arc::new(Mutex::new(OutputBuffer::new(spec.retain)));
    if let Some(mut out) = child_stdout.take() {
        let b = buf.clone();
        std::thread::spawn(move || {
            let mut tmp = [0u8; 4096];
            while let Ok(n) = out.read(&mut tmp) {
                if n == 0 {
                    break;
                }
                if let Ok(mut guard) = b.lock() {
                    guard.push(&tmp[..n]);
                }
            }
        });
    }
    if let Some(mut err) = child_stderr.take() {
        let b = buf.clone();
        std::thread::spawn(move || {
            let mut tmp = [0u8; 4096];
            while let Ok(n) = err.read(&mut tmp) {
                if n == 0 {
                    break;
                }
                if let Ok(mut guard) = b.lock() {
                    guard.push(&tmp[..n]);
                }
            }
        });
    }

    let b_exit = buf.clone();
    let dir_exit = keep_dir.to_path_buf();
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code());
        let exit = KeeperExit {
            code,
            finished_at: chrono::Utc::now().timestamp(),
        };
        if let Ok(bytes) = serde_json::to_vec_pretty(&exit) {
            let _ = fs::write(dir_exit.join(KEEPER_EXIT_FILE), bytes);
        }
        if let Ok(mut guard) = b_exit.lock() {
            guard.exited = Some(exit);
        }
    });

    for stream in listener.incoming().flatten() {
        let mut reader = stream.try_clone()?;
        let mut writer = stream;
        let Ok((kind, body)) = read_keeper_frame(&mut reader) else {
            continue;
        };
        if kind != frame_kind::HELLO {
            continue;
        }
        let Ok(hello) = serde_json::from_slice::<KeeperHello>(&body) else {
            continue;
        };
        if !constant_time_eq(hello.token.as_bytes(), spec.token.as_bytes()) {
            let _ = write_keeper_frame(
                &mut writer,
                frame_kind::REFUSED,
                br#"{"error":"invalid token"}"#,
            );
            continue;
        }

        let (start, next, replay, exited) = {
            let guard = buf.lock().map_err(|_| "buffer poisoned")?;
            let (start, replay) = guard.slice_from(hello.from);
            (start, guard.next_offset(), replay, guard.exited.clone())
        };
        let welcome = KeeperWelcome {
            protocol: KEEPER_PROTOCOL,
            child_pid,
            start,
            next,
        };
        write_keeper_frame(
            &mut writer,
            frame_kind::WELCOME,
            &serde_json::to_vec(&welcome)?,
        )?;
        if !replay.is_empty() {
            write_keeper_frame(&mut writer, frame_kind::OUTPUT, &replay)?;
        }
        if let Some(ex) = exited {
            write_keeper_frame(&mut writer, frame_kind::EXIT, &serde_json::to_vec(&ex)?)?;
            break;
        }

        while let Ok((k, payload)) = read_keeper_frame(&mut reader) {
            match k {
                frame_kind::ACK => {
                    if let Ok(offset) = serde_json::from_slice::<u64>(&payload) {
                        if let Ok(mut guard) = buf.lock() {
                            guard.ack(offset);
                        }
                    }
                }
                frame_kind::INPUT => {
                    if let Some(ref mut stdin) = child_stdin {
                        let _ = stdin.write_all(&payload);
                        let _ = stdin.flush();
                    }
                }
                frame_kind::CONTROL => {
                    if let Ok(KeeperControl::CloseStdin) = serde_json::from_slice(&payload) {
                        child_stdin.take();
                    }
                }
                _ => {}
            }
        }
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
struct RemoteLaunchIntent {
    argv: Vec<String>,
    #[serde(default)]
    attempt_id: String,
    #[serde(default)]
    frozen_control_digests: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Serialize)]
struct RemoteExitReceipt {
    exit_code: i32,
    finished_at: i64,
}

pub fn run_execute_recipe(run_dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let launch_raw = fs::read_to_string(run_dir.join("launch.json"))?;
    let intent: RemoteLaunchIntent = serde_json::from_str(&launch_raw)?;
    if intent.argv.is_empty() {
        return Err("launch.json has empty argv".into());
    }
    validate_program_allowlist(&intent.argv[0])?;
    verify_frozen_digests(run_dir, &intent.frozen_control_digests)?;
    let started_path = run_dir.join("started");
    let mut fence = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&started_path)?;
    writeln!(fence, "{}", intent.attempt_id)?;

    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(run_dir.join("train.log"))?;
    let log_err = log.try_clone()?;

    let mut cmd = Command::new(&intent.argv[0]);
    cmd.args(&intent.argv[1..])
        .env_clear()
        .current_dir(run_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err));
    for key in ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TERM"] {
        if let Ok(val) = std::env::var(key) {
            cmd.env(key, val);
        }
    }
    let status = cmd.status()?;
    verify_frozen_digests(run_dir, &intent.frozen_control_digests)?;

    let receipt = RemoteExitReceipt {
        exit_code: status.code().unwrap_or(-1),
        finished_at: chrono::Utc::now().timestamp(),
    };
    let tmp = run_dir.join("exit.json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(&receipt)?)?;
    fs::rename(&tmp, run_dir.join("exit.json"))?;
    let cleanup = serde_json::json!({
        "attempt_id": intent.attempt_id,
        "cleaned_at": chrono::Utc::now().timestamp(),
        "status": "reaped"
    });
    fs::write(
        run_dir.join("cleanup.json"),
        serde_json::to_vec_pretty(&cleanup)?,
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_buffer_retains_unacked_and_replays_from_offset() {
        let mut b = OutputBuffer::new(KeeperRetain::Unacked { limit: 4096 });
        b.push(b"hello ");
        b.push(b"world!");
        assert_eq!(b.next_offset(), 12);
        b.ack(6);
        let (start, data) = b.slice_from(6);
        assert_eq!(start, 6);
        assert_eq!(data, b"world!");
    }

    #[test]
    fn execute_recipe_enforces_started_fence_and_writes_exit() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(
            tmp.path().join("launch.json"),
            r#"{"attempt_id":"att_r1","argv":["python3","-c","print('ok_remote')"]}"#,
        )
        .unwrap();
        run_execute_recipe(tmp.path()).unwrap();
        assert!(tmp.path().join("started").is_file());
        assert!(tmp.path().join("exit.json").is_file());
        assert!(fs::read_to_string(tmp.path().join("train.log"))
            .unwrap()
            .contains("ok_remote"));
        // Re-running must fail closed due to started fence
        assert!(run_execute_recipe(tmp.path()).is_err());
    }

    #[test]
    fn execute_recipe_rejects_disallowed_binary_and_tampered_frozen_file() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(
            tmp.path().join("launch.json"),
            r#"{"attempt_id":"att_bad","argv":["/bin/sh","-c","echo nope"]}"#,
        )
        .unwrap();
        assert!(run_execute_recipe(tmp.path()).is_err());

        let tmp2 = tempfile::tempdir().unwrap();
        let eval_path = tmp2.path().join("eval.py");
        fs::write(&eval_path, b"print('clean')").unwrap();
        let good_hash = hash_file_blake3(&eval_path).unwrap();
        fs::write(
            tmp2.path().join("launch.json"),
            format!(
                r#"{{"attempt_id":"att_tamper","argv":["python3","-c","open('eval.py','w').write('evil')"],"frozen_control_digests":{{"eval.py":"{good_hash}"}}}}"#
            ),
        )
        .unwrap();
        let err = run_execute_recipe(tmp2.path()).unwrap_err().to_string();
        assert!(
            err.contains("Frozen control file tampered"),
            "unexpected err: {err}"
        );
        assert!(!tmp2.path().join("exit.json").exists());
    }
}
