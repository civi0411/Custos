pub mod adapter;
pub mod binary;
pub mod catalog;
pub mod inbound_adapter;
#[cfg(any(test, feature = "test-support"))]
pub mod mock;
pub mod observer;
pub mod registry;
pub mod spec;
pub mod stream;
pub mod transport;
pub mod wrappers;

pub use adapter::{
    ActiveStdinGuard, ActiveStdinRegistry, CliAgentAdapter, CliHarness, GatewayMode,
};
pub use binary::{probe_binary_available, resolve_binary_path};
pub use catalog::{find_spec, SPECS};
pub use inbound_adapter::InboundProtocolAgentAdapter;
#[cfg(any(test, feature = "test-support"))]
pub use mock::MockHarnessState;
pub use observer::{CancellableObserver, NoopObserver};
pub use registry::*;
pub use spec::{HarnessSpec, HeadlessArgs, StreamProtocol};
pub use stream::{extract_observed_intents, format_acp_permission_reply};
pub use wrappers::{
    ClaudeCodeHarnessAdapter, CodexHarnessAdapter, GenericCliHarnessAdapter, GooseHarnessAdapter,
    OpenCodeHarnessAdapter,
};
