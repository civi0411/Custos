//! Repeatable multi-agent SQLite WAL benchmark harness (1 / 5 / 10 / 20 concurrent agents)
//! comparing `PRAGMA synchronous = NORMAL` vs `FULL`.
//!
//! Run manually with:
//! `cargo test -p custos-tests-e2e --test storage_benchmark -- --ignored --nocapture`

use custos_contracts::Task;
use custos_storage::SqliteTaskStore;
use std::sync::{Arc, Barrier};
use std::thread;
use std::time::{Duration, Instant};

fn percentile(sorted: &[Duration], pct: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = (((sorted.len() - 1) as f64) * pct).round() as usize;
    sorted[idx.min(sorted.len() - 1)].as_secs_f64() * 1000.0
}

fn run_matrix_cell(agents: usize, ops_per_agent: usize, sync_mode: &str) {
    let tmp = tempfile::tempdir().unwrap();
    let db_path = tmp.path().join("bench.db");
    let store = Arc::new(SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap());
    {
        let conn = store.db().lock().unwrap();
        conn.execute_batch(&format!("PRAGMA synchronous = {sync_mode};"))
            .unwrap();
    }

    let barrier = Arc::new(Barrier::new(agents));
    let wall_start = Instant::now();
    let mut handles = Vec::with_capacity(agents);
    for a in 0..agents {
        let st = Arc::clone(&store);
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            let mut write_latencies = Vec::with_capacity(ops_per_agent);
            b.wait();
            for i in 0..ops_per_agent {
                let id = format!("t-a{a}-i{i}");
                let t = Task::new(id, format!("Bench {a}/{i}"));
                let t0 = Instant::now();
                st.tasks().save_task(&t).unwrap();
                write_latencies.push(t0.elapsed());
                if i % 4 == 0 {
                    let _ = st.tasks().list_tasks().unwrap();
                }
            }
            write_latencies
        }));
    }

    let mut all_lat = Vec::with_capacity(agents * ops_per_agent);
    for h in handles {
        all_lat.extend(h.join().unwrap());
    }
    let wall_secs = wall_start.elapsed().as_secs_f64();
    all_lat.sort();

    let (wal_bytes, shm_bytes) = custos_storage::connection::pragmas::db_sidecar_bytes(&db_path);
    let total_ops = agents * ops_per_agent;
    let persisted = store.tasks().list_tasks().unwrap().len();
    assert_eq!(persisted, total_ops, "zero committed tasks may be lost");
    let integrity: String = store
        .db()
        .lock()
        .unwrap()
        .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
        .unwrap();
    assert_eq!(integrity, "ok");

    println!(
        "sync={:<6} agents={:<2} ops={:<4} wall={:.3}s tput={:.1} ops/s p50={:.2}ms p95={:.2}ms p99={:.2}ms wal={}B shm={}B",
        sync_mode,
        agents,
        total_ops,
        wall_secs,
        (total_ops as f64) / wall_secs.max(1e-6),
        percentile(&all_lat, 0.50),
        percentile(&all_lat, 0.95),
        percentile(&all_lat, 0.99),
        wal_bytes,
        shm_bytes,
    );
}

#[test]
#[ignore = "Manual benchmark: run with --ignored --nocapture"]
fn bench_sqlite_wal_normal_vs_full() {
    for sync_mode in ["NORMAL", "FULL"] {
        for agents in [1, 5, 10, 20] {
            let ops_per_agent = if agents == 1 { 40 } else { 20 };
            run_matrix_cell(agents, ops_per_agent, sync_mode);
        }
    }
}
