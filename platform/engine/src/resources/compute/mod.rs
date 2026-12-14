//! Sovereign Compute & Hardware Workload Runtime (GPU-A / GPU-B / GPU-C / GPU-D / GPU-E / GPU-F)

pub mod admission;
pub mod evaluation;
pub mod placement;
pub mod relay;
pub mod remote;
pub mod signals;
pub mod training;

pub use admission::WorkloadAdmissionCoordinator;
pub use evaluation::ModelEvaluationRunner;
pub use placement::OptionalConsumerPlacementEngine;
pub use relay::CheckpointRelayCoordinator;
pub use remote::{observe_attempt_with_target, RemoteExecutionCoordinator};
pub use signals::{evaluate_tripwires, parse_progress_line, TripwireInput, PROGRESS_PREFIX};
pub use training::LocalTrainingRunner;
