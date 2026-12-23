use super::*;

fn store(root: &Path) -> WorkbenchDatasetStore {
    WorkbenchDatasetStore::new(root, "research", DataModality::Science).unwrap()
}

#[test]
fn immutable_dataset_publication_is_idempotent_and_rejects_id_reuse() {
    let root = tempfile::tempdir().unwrap();
    let store = store(root.path());
    let first = store
        .write_immutable_dataset(
            "dataset-fixed",
            PipelineStage::Gold,
            DatasetFormat::ZstdJsonLines,
            Vec::new(),
            None,
            1,
            b"{\"value\":1}\n",
        )
        .unwrap();
    let replay = store
        .write_immutable_dataset(
            "dataset-fixed",
            PipelineStage::Gold,
            DatasetFormat::ZstdJsonLines,
            Vec::new(),
            None,
            1,
            b"{\"value\":1}\n",
        )
        .unwrap();
    assert_eq!(replay, first);

    let conflicting = store.write_immutable_dataset(
        "dataset-fixed",
        PipelineStage::Gold,
        DatasetFormat::ZstdJsonLines,
        Vec::new(),
        None,
        1,
        b"{\"value\":2}\n",
    );
    assert!(matches!(conflicting, Err(DomainError::Conflict(_))));
    assert_eq!(
        store.read_verified_bytes(&first).unwrap(),
        b"{\"value\":1}\n"
    );
}

#[test]
fn immutable_dataset_recovers_sidecar_after_payload_publication() {
    let root = tempfile::tempdir().unwrap();
    let store = store(root.path());
    let first = store
        .write_immutable_dataset(
            "dataset-recover",
            PipelineStage::Gold,
            DatasetFormat::ZstdJsonLines,
            Vec::new(),
            None,
            1,
            b"{\"value\":1}\n",
        )
        .unwrap();
    fs::remove_file(store.datasets_dir().join("dataset-recover.meta.json")).unwrap();
    let recovered = store
        .write_immutable_dataset(
            "dataset-recover",
            PipelineStage::Gold,
            DatasetFormat::ZstdJsonLines,
            Vec::new(),
            None,
            1,
            b"{\"value\":1}\n",
        )
        .unwrap();
    assert_eq!(recovered, first);
    assert_eq!(
        store.read_verified_bytes(&recovered).unwrap(),
        b"{\"value\":1}\n"
    );
}

#[tokio::test]
async fn dataset_provenance_survives_sidecar_round_trip_and_replay() {
    let root = tempfile::tempdir().unwrap();
    let store = store(root.path());
    let provenance = DatasetProvenance {
        consent_granted: true,
        curation_policy: "curation-v1".into(),
        selected_record_ids: vec!["record-1".into()],
        selected_record_digests: vec!["digest-1".into()],
        source_session_ids: vec!["session-1".into()],
        eval_revision: Some("eval-r1".into()),
        grader_revision: Some("grader-r1".into()),
    };
    let handle = store
        .write_immutable_dataset_with_provenance(
            "dataset-provenance",
            PipelineStage::Gold,
            DatasetFormat::JsonLines,
            Vec::new(),
            None,
            1,
            b"{\"value\":1}\n",
            Some(provenance.clone()),
        )
        .unwrap();
    assert_eq!(handle.provenance, Some(provenance.clone()));
    assert_eq!(
        store.inspect_dataset("dataset-provenance").await.unwrap(),
        Some(handle.clone())
    );
    assert_eq!(
        store
            .write_immutable_dataset_with_provenance(
                "dataset-provenance",
                PipelineStage::Gold,
                DatasetFormat::JsonLines,
                Vec::new(),
                None,
                1,
                b"{\"value\":1}\n",
                Some(provenance),
            )
            .unwrap(),
        handle
    );
}
