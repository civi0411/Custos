//! Pure Zero-I/O SecretGate scanner (5 surfaces, contextual ASCII entropy, 0 side effects).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SecretFindingKind {
    SensitiveFile,
    PrivateKeyHeader,
    KnownTokenPrefix,
    HighEntropyToken,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SecretFinding {
    pub location: String,
    pub kind: SecretFindingKind,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SecretVerdict {
    Clean,
    NeedsPermit {
        reason: PermitReason,
        findings: Vec<SecretFinding>,
    },
    Blocked {
        reason: BlockReason,
        findings: Vec<SecretFinding>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum PermitReason {
    RedactRequired,
    AllowlistRequired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BlockReason {
    PrivateKeyDetected,
    SensitiveEnvFile,
}

#[derive(Debug, Default, Clone)]
pub struct SecretScanReport {
    pub findings: Vec<SecretFinding>,
}

const KNOWN_PREFIXES: &[&str] = &[
    "ghp_",
    "github_pat_",
    "sk-ant-",
    "sk-",
    "xoxb-",
    "xoxp-",
    "xoxa-",
    "xoxr-",
    "xoxs-",
    "AKIA",
    "npm_",
    "AIza",
];

const SENSITIVE_CTX: &[&str] = &[
    "secret",
    "token",
    "api_key",
    "apikey",
    "password",
    "passwd",
    "auth",
    "bearer",
    "credential",
];

fn is_sensitive_filename(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let base = lower.rsplit('/').next().unwrap_or(&lower);
    base == ".env"
        || base.starts_with(".env.")
        || matches!(base, "id_rsa" | "id_ed25519" | "id_ecdsa" | "credentials")
        || base.ends_with(".pem")
        || base.ends_with(".p12")
        || base.ends_with(".key")
        || lower.ends_with(".aws/credentials")
}

fn shannon_entropy_ascii(s: &str) -> f64 {
    let mut counts = [0u32; 128];
    let mut len = 0u32;
    for b in s.bytes() {
        if b < 128 {
            counts[b as usize] += 1;
            len += 1;
        }
    }
    if len == 0 {
        return 0.0;
    }
    let f_len = f64::from(len);
    let mut ent = 0.0;
    for &c in &counts {
        if c > 0 {
            let p = f64::from(c) / f_len;
            ent -= p * p.log2();
        }
    }
    ent
}

fn is_hex_oid(tok: &str) -> bool {
    (tok.len() == 40 || tok.len() == 64) && tok.bytes().all(|b| b.is_ascii_hexdigit())
}

pub struct SecretGate;

impl SecretGate {
    pub fn scan_text(location: &str, text: &str, report: &mut SecretScanReport) {
        if is_sensitive_filename(location) {
            report.findings.push(SecretFinding {
                location: location.to_string(),
                kind: SecretFindingKind::SensitiveFile,
                detail: "Sensitive credential/env filename".into(),
            });
        }
        if location.ends_with("Cargo.lock") || location.ends_with("package-lock.json") {
            return;
        }
        if text.contains("-----BEGIN ") && text.contains("PRIVATE KEY-----") {
            report.findings.push(SecretFinding {
                location: location.to_string(),
                kind: SecretFindingKind::PrivateKeyHeader,
                detail: "PEM private key header".into(),
            });
        }
        for line in text.lines() {
            let lower_line = line.to_ascii_lowercase();
            let has_ctx =
                SENSITIVE_CTX.iter().any(|k| lower_line.contains(k)) || line.contains('=');
            for raw_tok in line.split(|c: char| {
                c.is_whitespace() || matches!(c, '=' | ':' | '"' | '\'' | ',' | ';')
            }) {
                let tok = raw_tok.trim();
                if tok.len() < 12 {
                    continue;
                }
                if KNOWN_PREFIXES.iter().any(|p| tok.starts_with(p)) && tok.len() >= 16 {
                    report.findings.push(SecretFinding {
                        location: location.to_string(),
                        kind: SecretFindingKind::KnownTokenPrefix,
                        detail: format!("Matched token prefix near {}", &tok[..tok.len().min(8)]),
                    });
                    continue;
                }
                if has_ctx
                    && tok.is_ascii()
                    && (20..=256).contains(&tok.len())
                    && !is_hex_oid(tok)
                    && shannon_entropy_ascii(tok) > 4.5
                {
                    report.findings.push(SecretFinding {
                        location: location.to_string(),
                        kind: SecretFindingKind::HighEntropyToken,
                        detail: "High-entropy ASCII secret candidate".into(),
                    });
                }
            }
        }
    }

    pub fn scan_bytes(location: &str, bytes: &[u8], report: &mut SecretScanReport) {
        if let Ok(text) = std::str::from_utf8(bytes) {
            Self::scan_text(location, text, report);
        } else if is_sensitive_filename(location) {
            report.findings.push(SecretFinding {
                location: location.to_string(),
                kind: SecretFindingKind::SensitiveFile,
                detail: "Sensitive binary key filename".into(),
            });
        }
    }

    pub fn evaluate(report: SecretScanReport) -> SecretVerdict {
        if report.findings.is_empty() {
            return SecretVerdict::Clean;
        }
        if report
            .findings
            .iter()
            .any(|f| f.kind == SecretFindingKind::PrivateKeyHeader)
        {
            return SecretVerdict::Blocked {
                reason: BlockReason::PrivateKeyDetected,
                findings: report.findings,
            };
        }
        if report
            .findings
            .iter()
            .any(|f| f.kind == SecretFindingKind::SensitiveFile)
        {
            return SecretVerdict::Blocked {
                reason: BlockReason::SensitiveEnvFile,
                findings: report.findings,
            };
        }
        if report
            .findings
            .iter()
            .any(|f| f.kind == SecretFindingKind::KnownTokenPrefix)
        {
            return SecretVerdict::NeedsPermit {
                reason: PermitReason::RedactRequired,
                findings: report.findings,
            };
        }
        SecretVerdict::NeedsPermit {
            reason: PermitReason::AllowlistRequired,
            findings: report.findings,
        }
    }
}
