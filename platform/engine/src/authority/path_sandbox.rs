//! Sandbox Path Containment Guard (re-exported from `custos-contracts`).

pub use custos_contracts::PathSandbox;

#[cfg(test)]
mod tests {
    use super::*;
    use custos_contracts::DomainError;
    use std::path::PathBuf;

    #[test]
    fn reexported_path_sandbox_enforces_root_and_containment() {
        assert!(PathSandbox::new("").is_err());
        assert!(PathSandbox::new("workspace").is_err());
        let sandbox = PathSandbox::new(PathBuf::from("/mock/workspace")).unwrap();
        assert!(sandbox.resolve_and_contain("subfolder/file.txt").is_ok());
        assert!(matches!(
            sandbox.resolve_and_contain("../../etc/passwd"),
            Err(DomainError::Unauthorized(_))
        ));
    }
}
