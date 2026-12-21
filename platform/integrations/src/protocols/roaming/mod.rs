//! Peer-to-peer roaming transport for Custos agents.
//!
//! This module lets a Custos agent expose itself over the internet via
//! [iroh](https://iroh.computer) so that a remote ACP/A2A client (another Custos node, or
//! any other ACP client) can connect to and drive it through a
//! relay, with no open ports.
//!
//! # Building blocks
//!
//! * [`RoamingIdentity`] — a persisted ed25519 node key whose public half is
//!   the iroh endpoint id (self-certifying at the QUIC-TLS handshake).
//! * [`ConnectionCard`] — a non-secret, shareable string carrying a node's
//!   public key + relay URLs (plus a short fingerprint for out-of-band
//!   verification). It never expires and grants nothing on its own.
//! * [`TrustBook`] — the local, mutual allowlist: which peer keys this node
//!   accepts, plus revocations. Access exists only by accepting a key; there is
//!   no bearer token. An accepted peer gets Custos's full ACP/A2A surface.
//! * [`RoamingNode`] — owns the iroh endpoint + router, hosts agents over the
//!   `custos-acp/1` ALPN, and dials remote agents.
//!
//! The module deliberately knows nothing about concrete agent internals: hosting
//! is driven through the [`AcpStreamServer`] trait, which the integration layer
//! implements. This keeps the heavy iroh dependency modularized.

mod card;
mod directory;
mod error;
mod frame;
mod handshake;
mod identity;
mod node;
pub mod peer_dispatch;
mod peerbook;
pub mod permit_approval;
mod relay;
mod trust;

pub use card::ConnectionCard;
pub use directory::{Direction, Directory, PeerEntry};
#[doc(inline)]
pub use iroh::EndpointId;
pub use peer_dispatch::*;
pub use permit_approval::SignedPermitApproval;

/// Parse an [`EndpointId`] (a peer's public key) from its string form.
pub fn parse_endpoint_id(s: &str) -> Result<EndpointId, RoamingError> {
    s.parse()
        .map_err(|e| RoamingError::Identity(format!("invalid endpoint id `{s}`: {e}")))
}
pub use error::RoamingError;
pub use identity::{default_key_path, RoamingIdentity};
pub use node::{
    AcpStreamServer, RoamingClientStream, RoamingConfig, RoamingNode, ROAMING_ACP_ALPN,
};
pub use peerbook::{PeerBook, PeerRecord};
pub use relay::{RelayEntry, RelaySettings};
pub use trust::TrustBook;
