//! CustosToolRelay: 127.0.0.1 loopback credential proxy.
//!
//! Rejects browser `Origin` headers so untrusted web pages cannot probe local
//! credentials, and injects OAuth/Bearer headers without exposing secrets to
//! worker subprocess environments.

use std::net::SocketAddr;

#[derive(Debug, Clone)]
pub struct CustosToolRelayConfig {
    pub bind_addr: SocketAddr,
}

impl Default for CustosToolRelayConfig {
    fn default() -> Self {
        Self {
            bind_addr: SocketAddr::from(([127, 0, 0, 1], 0)),
        }
    }
}

pub struct CustosToolRelay;

impl CustosToolRelay {
    /// Rejects requests carrying a browser `Origin` header to prevent CSRF/DNS-rebinding.
    pub fn validate_request_headers(headers: &[(String, String)]) -> Result<(), &'static str> {
        for (k, _) in headers {
            if k.eq_ignore_ascii_case("origin") {
                return Err("Browser Origin header is forbidden on CustosToolRelay");
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relay_blocks_browser_origin_header() {
        let bad = vec![("Origin".into(), "https://evil.example".into())];
        assert!(CustosToolRelay::validate_request_headers(&bad).is_err());

        let ok = vec![("Content-Type".into(), "application/json".into())];
        assert!(CustosToolRelay::validate_request_headers(&ok).is_ok());
    }
}

