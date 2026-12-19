use super::*;
use super::*;
use custos_contracts::ComputeBackendKind;

fn in_memory_repo() -> ExperimentAttemptRepository {
    let conn = Connection::open_in_memory().unwrap();
    crate::migrations::run_migrations(&conn).unwrap();
    ExperimentAttemptRepository::new(Arc::new(Mutex::new(conn)))
}

#[test]
fn test_attempt_crud_and_outbox() {
    let repo = in_memory_repo();
    let attempt = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
    repo.save_attempt(&attempt).unwrap();

    let fetched = repo
        .get_attempt(&attempt.id)
        .unwrap()
        .expect("Must find attempt");
    assert_eq!(fetched.id, attempt.id);
    assert_eq!(fetched.experiment_id, "exp_1");
    assert_eq!(fetched.exec_state, ExecState::Planned);

    let list = repo.list_attempts_for_experiment("exp_1").unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, attempt.id);
    assert_eq!(repo.list_all_attempts().unwrap(), vec![attempt]);
}

#[test]
fn list_all_attempts_keeps_distinct_experiments() {
    let repo = in_memory_repo();
    let first = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
    let second = ExecutionAttempt::new("exp_2", "recipe_2", ComputeBackendKind::Local, None);
    repo.save_attempt(&first).unwrap();
    repo.save_attempt(&second).unwrap();

    let attempts = repo.list_all_attempts().unwrap();
    assert_eq!(attempts.len(), 2);
    assert!(attempts.iter().any(|item| item.experiment_id == "exp_1"));
    assert!(attempts.iter().any(|item| item.experiment_id == "exp_2"));
}

#[test]
fn test_invocation_idempotency_conflict() {
    let repo = in_memory_repo();
    let attempt = ExecutionAttempt::new("exp_1", "recipe_1", ComputeBackendKind::Local, None);
    repo.save_attempt(&attempt).unwrap();

    let inv = Invocation {
        id: new_id("inv"),
        attempt_id: attempt.id.clone(),
        op: "submit".into(),
        idempotency_key: "idem_123".into(),
        argv_fingerprint: "sha256:abc".into(),
        outcome: InvocationOutcome::Ok,
    };
    repo.record_invocation(&inv).unwrap();

    // Duplicate idempotency key must return Conflict error
    let dup = Invocation {
        id: new_id("inv"),
        attempt_id: attempt.id.clone(),
        op: "submit".into(),
        idempotency_key: "idem_123".into(),
        argv_fingerprint: "sha256:abc".into(),
        outcome: InvocationOutcome::Ok,
    };
    assert!(repo.record_invocation(&dup).is_err());
}

#[test]
fn test_d4_checkpoint_promotion_generation_fencing() {
    let repo = in_memory_repo();
    let exp = "exp_fencing";

    // Generation 1 promotes successfully
    let res1 = repo.promote_checkpoint(exp, 1, "ckpt_1", 100).unwrap();
    assert_eq!(
        res1,
        PromotionOutcome::Promoted {
            canonical_step: 100
        }
    );

    // Generation 2 promotes successfully
    let res2 = repo.promote_checkpoint(exp, 2, "ckpt_2", 200).unwrap();
    assert_eq!(
        res2,
        PromotionOutcome::Promoted {
            canonical_step: 200
        }
    );

    // D4: Stale writer with Generation 1 tries to promote -> rejected with StaleGeneration
    let stale = repo.promote_checkpoint(exp, 1, "ckpt_stale", 150).unwrap();
    assert_eq!(
        stale,
        PromotionOutcome::StaleGeneration {
            actual_generation: 2
        }
    );
}

#[test]
fn test_crash_reconciliation_to_uncertain() {
    let repo = in_memory_repo();
    let mut attempt =
        ExecutionAttempt::new("exp_crash", "recipe_1", ComputeBackendKind::Local, None);
    attempt.exec_state = ExecState::Running;
    attempt.resource_state = ResourceState::ReleaseRequested;
    repo.save_attempt(&attempt).unwrap();

    // Reconcile on crash
    let count = repo.reconcile_attempts_on_startup().unwrap();
    assert_eq!(count, 1);

    let reconciled = repo.get_attempt(&attempt.id).unwrap().unwrap();
    assert_eq!(reconciled.exec_state, ExecState::Uncertain);
    assert_eq!(reconciled.resource_state, ResourceState::Unknown);
}

#[test]
fn test_active_attempts_and_idempotent_attention_flags() {
    let repo = in_memory_repo();
    let mut active = ExecutionAttempt::new("exp_1", "rcp_1", ComputeBackendKind::Local, None);
    active.exec_state = ExecState::Running;
    active.source_digest = Some("sha256:abc".into());
    repo.save_attempt(&active).unwrap();

    let mut collected = ExecutionAttempt::new("exp_1", "rcp_1", ComputeBackendKind::Local, None);
    collected.exec_state = ExecState::Collected;
    repo.save_attempt(&collected).unwrap();

    let listed = repo.list_active_attempts().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, active.id);
    assert_eq!(listed[0].source_digest.as_deref(), Some("sha256:abc"));

    let flag = AttentionFlag::new(
        &active.id,
        AttentionFlagKind::NonFinite,
        "nan_step_10",
        "NaN loss",
        "loss=nan at step 10",
        1000,
    );
    assert!(repo.save_attention_flag_idempotent(&flag).unwrap());
    assert!(!repo.save_attention_flag_idempotent(&flag).unwrap());
    let flags = repo.list_attention_flags(&active.id).unwrap();
    assert_eq!(flags.len(), 1);
    assert_eq!(flags[0].fingerprint, "nan_step_10");
}
