pub mod cstb;
pub mod header;
pub mod key_wrap;
pub mod padding;

pub use cstb::{CstbBundle, MAX_BODY_CT_LEN, TRAILER_LEN};
pub use header::{
    OuterHeader, CSTB_MAGIC, CSTB_VERSION, FLAG_HAS_XET_REFS, FLAG_PADDED, OUTER_HEADER_LEN,
};
pub use key_wrap::{
    validate_argon2_params, KdfKind, KeyWrapEntry, WrapTarget, KEY_WRAP_ENTRY_LEN, MAX_KEY_WRAPS,
};
pub use padding::{compress_and_pad, unpad_and_decompress, MAX_MANIFEST_BYTES};
