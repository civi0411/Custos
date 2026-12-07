//! Cloud Model Providers, HTTP Transport, and Wire Codecs.

pub mod codecs;
#[cfg(any(test, feature = "test-support"))]
pub mod fake;
pub mod google_codeassist;
pub use google_codeassist as antigravity;
pub mod transport;
