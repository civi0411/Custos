//! Browser Subagent & Accessibility Skills
//!
//! Provides skills for auditing accessibility trees and dispatching autonomous
//! browser subagent workflows within Custos OI boundaries.

pub mod ax_tree_audit;

pub use ax_tree_audit::AxTreeAuditSkill;
