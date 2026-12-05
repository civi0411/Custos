-- Scale indexes for high-frequency turn, task, span, and telemetry pruning paths.
CREATE INDEX IF NOT EXISTS idx_session_journal_session
    ON session_journal (session_id, entry_id);

CREATE INDEX IF NOT EXISTS idx_tasks_created_at
    ON tasks (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_spans_task_id
    ON spans (task_id);

CREATE INDEX IF NOT EXISTS idx_supervision_logs_ts
    ON supervision_logs (timestamp_ms);

CREATE INDEX IF NOT EXISTS idx_run_step_spans_started
    ON run_step_spans (started_at_ms);
