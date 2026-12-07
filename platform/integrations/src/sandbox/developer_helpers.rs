//! Helper utilities for `SovereignDeveloperAdapter`:
//! - UTF-8 safe head+tail output truncation (preserves compiler errors at tail)
//! - 1-based inclusive line-range slicing for `read_file`
//! - Exact surgical `old_str` -> `new_str` replacement for `edit_file`
//! - Drop-safe Unix process-group kill guard for `bash`

use custos_contracts::DomainError;

/// Truncates `text` to at most `max_bytes`, keeping 40% head and 60% tail on UTF-8 char boundaries.
pub fn truncate_head_tail(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let head_budget = (max_bytes * 2) / 5;
    let tail_budget = max_bytes.saturating_sub(head_budget);

    let mut head_end = head_budget.min(text.len());
    while head_end > 0 && !text.is_char_boundary(head_end) {
        head_end -= 1;
    }

    let mut tail_start = text.len().saturating_sub(tail_budget);
    while tail_start < text.len() && !text.is_char_boundary(tail_start) {
        tail_start += 1;
    }

    if head_end >= tail_start {
        return text[..head_end].to_string();
    }

    let omitted = tail_start - head_end;
    format!(
        "{}\n... [truncated {} bytes from middle] ...\n{}",
        &text[..head_end],
        omitted,
        &text[tail_start..]
    )
}

/// Slices `content` by optional 1-based inclusive `start_line` and `end_line`.
/// When either bound is provided, prefixes each line with its 1-based line number.
pub fn slice_lines_1based(
    content: &str,
    start_line: Option<usize>,
    end_line: Option<usize>,
) -> (String, usize, usize, usize) {
    let lines: Vec<&str> = content.lines().collect();
    let total = lines.len();
    if start_line.is_none() && end_line.is_none() {
        return (content.to_string(), 1, total.max(1), total);
    }
    if total == 0 {
        return (String::new(), 1, 0, 0);
    }
    let start = start_line.unwrap_or(1).max(1).min(total);
    let end = end_line.unwrap_or(total).max(start).min(total);
    let mut out = String::new();
    for (idx, line) in lines[(start - 1)..end].iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        out.push_str(&format!("{}: {}", start + idx, line));
    }
    (out, start, end, total)
}

/// Applies surgical exact replacement of `old_str` with `new_str`.
pub fn apply_surgical_edit(
    existing: &str,
    old_str: &str,
    new_str: &str,
    replace_all: bool,
) -> Result<(String, usize), DomainError> {
    if old_str.is_empty() {
        return Err(DomainError::Validation(
            "'old_str' cannot be empty when performing surgical edit_file".into(),
        ));
    }
    let matches = existing.matches(old_str).count();
    if matches == 0 {
        return Err(DomainError::Validation(
            "edit_file failed: 'old_str' was not found in file. Read the target lines first to ensure exact whitespace match.".into(),
        ));
    }
    if matches > 1 && !replace_all {
        return Err(DomainError::Validation(format!(
            "edit_file failed: 'old_str' matched {matches} locations. Include more surrounding lines in 'old_str' to make it unique, or set replace_all=true."
        )));
    }
    let updated = if replace_all {
        existing.replace(old_str, new_str)
    } else {
        existing.replacen(old_str, new_str, 1)
    };
    let applied = if replace_all { matches } else { 1 };
    Ok((updated, applied))
}

/// Ensures an entire spawned shell process group is killed on timeout or task cancellation.
pub struct ProcessGroupKillGuard {
    pid: Option<u32>,
}

impl ProcessGroupKillGuard {
    pub fn new(pid: Option<u32>) -> Self {
        Self { pid }
    }

    pub fn disarm(&mut self) {
        self.pid = None;
    }
}

impl Drop for ProcessGroupKillGuard {
    fn drop(&mut self) {
        if let Some(pid) = self.pid.take() {
            #[cfg(unix)]
            unsafe {
                let _ = libc::kill(-(pid as i32), libc::SIGKILL);
            }
            #[cfg(windows)]
            {
                let _ = std::process::Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn();
            }
        }
    }
}
