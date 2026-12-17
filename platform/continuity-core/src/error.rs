use thiserror::Error;

#[derive(Debug, Error)]
pub enum ContinuityError {
    #[error("crypto error: {0}")]
    Crypto(String),
    #[error("wire format error: {0}")]
    Format(String),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("compression error: {0}")]
    Compression(String),
    #[error("secret gate blocked: {0}")]
    SecretBlocked(String),
    #[error("expired: {0}")]
    Expired(String),
}
