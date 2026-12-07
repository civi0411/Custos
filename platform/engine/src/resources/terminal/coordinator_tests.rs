use super::*;

#[tokio::test]
#[cfg(unix)]
async fn test_terminal_coordinator_lifecycle() {
    let temp = tempfile::tempdir().unwrap();
    let coord =
        TerminalCoordinator::new(Arc::new(custos_integrations::terminal::NativePtyDriver));

    // 1. Spawn echo command
    let session = coord
        .spawn("ws-test", temp.path(), Some("echo hello_world"), 80, 24)
        .await
        .unwrap();

    assert_eq!(session.workspace_id, "ws-test");
    assert_eq!(session.cols, 80);

    // 2. Poll output
    tokio::time::sleep(tokio::time::Duration::from_millis(300)).await;
    let chunk = coord.read_output(&session.id, 0, 4096).await.unwrap();
    assert!(chunk.data.contains("hello_world"));

    // 3. List sessions
    let list = coord.list_sessions(Some("ws-test")).await.unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, session.id);

    // 4. Terminate
    coord.terminate(&session.id).await.unwrap();
    let updated = coord.get_session(&session.id).await.unwrap();
    assert_eq!(updated.status, TerminalSessionStatus::Terminated);
}

#[tokio::test]
async fn test_terminal_coordinator_rejects_missing_directory() {
    let coord =
        TerminalCoordinator::new(Arc::new(custos_integrations::terminal::NativePtyDriver));
    let res = coord
        .spawn(
            "ws-test",
            Path::new("/nonexistent/directory/that/does/not/exist"),
            None,
            80,
            24,
        )
        .await;

    assert!(matches!(res, Err(DomainError::NotFound { .. })));
}

#[tokio::test]
#[cfg(unix)]
async fn terminal_eof_preserves_trailing_output() {
    let directory = tempfile::tempdir().unwrap();
    let coordinator =
        TerminalCoordinator::new(Arc::new(custos_integrations::terminal::NativePtyDriver));
    let session = coordinator
        .spawn(
            "output-drain",
            directory.path(),
            Some("printf 'start\\n'; printf 'final-marker\\n'"),
            80,
            24,
        )
        .await
        .unwrap();
    let output = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        let mut cursor = 0;
        let mut output = String::new();
        loop {
            let chunk = coordinator
                .read_output(&session.id, cursor, 4096)
                .await
                .unwrap();
            output.push_str(&chunk.data);
            cursor = chunk.next_seq;
            if chunk.is_eof {
                return output;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert!(output.contains("start"));
    assert!(output.contains("final-marker"));
    coordinator.terminate(&session.id).await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    assert_eq!(
        coordinator.get_session(&session.id).await.unwrap().status,
        TerminalSessionStatus::Terminated
    );
}

#[tokio::test]
#[cfg(unix)]
async fn reap_exited_and_idle_evicts_exited_and_orphaned_sessions() {
    let directory = tempfile::tempdir().unwrap();
    let coordinator =
        TerminalCoordinator::new(Arc::new(custos_integrations::terminal::NativePtyDriver));
    let exited_sess = coordinator
        .spawn("ws-reap", directory.path(), Some("echo done"), 80, 24)
        .await
        .unwrap();
    let idle_cmd = coordinator
        .spawn("ws-reap", directory.path(), Some("sleep 30"), 80, 24)
        .await
        .unwrap();
    let live_shell = coordinator
        .spawn("ws-reap", directory.path(), None, 80, 24)
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(150)).await;
    let _ = coordinator.terminate(&exited_sess.id).await;
    tokio::time::sleep(Duration::from_millis(30)).await;

    // With max_idle = 20ms: exited_sess (>=20ms) and idle_cmd (>20ms) are reaped,
    // while live_shell ($SHELL requires > 20ms * 6 = 120ms; touch activity first) survives!
    if let Some(inst) = coordinator.sessions.read().await.get(&live_shell.id) {
        *inst.last_activity_at.lock().unwrap() = Instant::now();
    }
    let reaped = coordinator.reap_exited_and_idle(Duration::from_millis(20));
    assert_eq!(reaped, 2);
    assert!(coordinator.get_session(&exited_sess.id).await.is_err());
    assert!(coordinator.get_session(&idle_cmd.id).await.is_err());
    assert!(coordinator.get_session(&live_shell.id).await.is_ok());
    let _ = coordinator.terminate(&live_shell.id).await;
}
