use super::*;
use custos_contracts::{WorkspaceId, WorkspaceKind};
use tokio::fs;

#[tokio::test]
async fn test_resolve_safe_path_rejects_traversal() {
    let temp_dir = std::env::temp_dir().join("custos_safe_path_test");
    let _ = fs::create_dir_all(&temp_dir).await;

    let err = resolve_safe_path(&temp_dir, "../outside.txt").unwrap_err();
    assert!(matches!(err, DomainError::Validation(_)));

    let err = resolve_safe_path(&temp_dir, "foo/../../outside.txt").unwrap_err();
    assert!(matches!(err, DomainError::Validation(_)));

    let ok = resolve_safe_path(&temp_dir, "src/main.rs").unwrap();
    assert_eq!(ok, temp_dir.join("src/main.rs"));

    let _ = fs::remove_dir_all(&temp_dir).await;
}

#[tokio::test]
async fn file_tree_reports_a_missing_directory() {
    let test_dir =
        std::env::temp_dir().join(format!("custos_ws_tree_error_{}", std::process::id()));
    let _ = fs::create_dir_all(&test_dir).await;
    let ws = ExecutionWorkspace::new(
        WorkspaceId::generate(),
        "tree_error_ws".to_string(),
        WorkspaceKind::Folder {
            path: test_dir.to_string_lossy().to_string(),
        },
        test_dir.to_string_lossy().to_string(),
    );

    let result = io::get_file_tree(&ws, Some("missing-subdirectory"), Some(1)).await;
    assert!(matches!(result, Err(DomainError::Validation(_))));

    let _ = fs::remove_dir_all(&test_dir).await;
}

#[tokio::test]
async fn test_file_read_write_lifecycle() {
    let test_dir = std::env::temp_dir().join(format!("custos_ws_file_test_{}", std::process::id()));
    let _ = fs::create_dir_all(&test_dir).await;

    let ws = ExecutionWorkspace::new(
        WorkspaceId::generate(),
        "test_ws".to_string(),
        WorkspaceKind::Folder {
            path: test_dir.to_string_lossy().to_string(),
        },
        test_dir.to_string_lossy().to_string(),
    );

    let coord = LocalWorkspaceFilesAdapter::new();

    // 1. Write file with parent creation
    let write_params = WriteWorkspaceFileParams::new(
        ws.id.clone(),
        "nested/dir/hello.txt",
        "Hello Custos Workspace File API!\nLine 2\n",
    );
    let written = coord
        .write_file(&ws, write_params)
        .await
        .expect("write file");
    assert_eq!(written.path, "nested/dir/hello.txt");
    assert_eq!(written.line_count, 2);
    assert!(!written.is_binary);

    // 2. Read file back
    let read = coord
        .read_file(&ws, "nested/dir/hello.txt", None)
        .await
        .expect("read file");
    assert_eq!(read.content, "Hello Custos Workspace File API!\nLine 2\n");
    assert_eq!(read.line_count, 2);

    // 3. Get file tree
    let tree = coord
        .get_file_tree(&ws, None, None)
        .await
        .expect("file tree");
    assert!(tree.total_files >= 1);
    assert!(tree
        .entries
        .iter()
        .any(|e| e.path == "nested/dir/hello.txt"));

    // 4. Test binary file read encodes base64
    let binary_path = test_dir.join("sample.bin");
    let sample_bytes = vec![0u8, 1, 2, 3, 255, 0, 42];
    fs::write(&binary_path, &sample_bytes)
        .await
        .expect("write binary");
    let read_bin = coord
        .read_file(&ws, "sample.bin", None)
        .await
        .expect("read binary");
    assert!(read_bin.is_binary);
    assert!(!read_bin.content.is_empty());
    use base64::Engine;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(&read_bin.content)
        .expect("valid base64");
    assert_eq!(decoded, sample_bytes);

    // An ASCII PDF header and non-UTF8 binary must survive byte-for-byte.
    for (name, bytes) in [
        (
            "paper.pdf",
            b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF".as_slice(),
        ),
        ("non-null.bin", &[0xff, 0xfe, 0x80, 1, 2]),
    ] {
        fs::write(test_dir.join(name), bytes).await.unwrap();
        let read = coord.read_file(&ws, name, None).await.unwrap();
        assert!(read.is_binary, "{name}");
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(read.content)
                .unwrap(),
            bytes
        );
    }
    fs::write(test_dir.join("large.pdf"), b"%PDF-1.7\ntruncated payload")
        .await
        .unwrap();
    let limited = coord.read_file(&ws, "large.pdf", Some(8)).await.unwrap();
    assert!(limited.truncated && limited.is_binary);
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(limited.content)
            .unwrap()
            .len(),
        8
    );
    fs::write(test_dir.join("utf8.txt"), "abcédef")
        .await
        .unwrap();
    let utf8 = coord.read_file(&ws, "utf8.txt", Some(4)).await.unwrap();
    assert!(!utf8.is_binary && utf8.truncated);
    assert_eq!(utf8.content, "abc");

    // 5. CRUD ops & bounded search via WorkspaceFilesPort
    let created_dir = coord.create_dir(&ws, "src/ops").await.unwrap();
    assert_eq!(created_dir, "src/ops");
    assert!(test_dir.join("src/ops").is_dir());
    assert!(coord.create_dir(&ws, "../escape").await.is_err());
    assert!(coord.create_dir(&ws, ".git/hooks").await.is_err());

    coord
        .write_file(
            &ws,
            WriteWorkspaceFileParams::new(
                ws.id.clone(),
                "src/ops/needle.rs",
                "pub const NEEDLE_VAL: usize = 7;\n",
            ),
        )
        .await
        .unwrap();
    let (from_p, to_p) = coord
        .rename_entry(&ws, "src/ops/needle.rs", "src/ops/renamed.rs")
        .await
        .unwrap();
    assert_eq!(from_p, "src/ops/needle.rs");
    assert_eq!(to_p, "src/ops/renamed.rs");

    let search_res = coord
        .search_files(&ws, "needle_val", false, 50)
        .await
        .unwrap();
    assert!(!search_res.truncated);
    assert_eq!(search_res.matches.len(), 1);
    assert_eq!(search_res.matches[0].path, "src/ops/renamed.rs");
    assert_eq!(search_res.matches[0].line, 1);

    assert!(coord.delete_entry(&ws, ".").await.is_err());
    assert!(coord.delete_entry(&ws, ".git").await.is_err());
    let deleted = coord.delete_entry(&ws, "src/ops/renamed.rs").await.unwrap();
    assert_eq!(deleted, "src/ops/renamed.rs");
    assert!(!test_dir.join("src/ops/renamed.rs").exists());

    let _ = fs::remove_dir_all(&test_dir).await;
}

struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[tokio::test]
async fn test_read_contained_file_bytes_boundaries_and_limits() {
    let ws1_dir = TempDirGuard(
        std::env::temp_dir().join(format!("custos_contained_ws1_{}", uuid::Uuid::new_v4())),
    );
    let ws2_dir = TempDirGuard(
        std::env::temp_dir().join(format!("custos_contained_ws2_{}", uuid::Uuid::new_v4())),
    );
    fs::create_dir_all(ws1_dir.0.join("nested")).await.unwrap();
    fs::create_dir_all(&ws2_dir.0).await.unwrap();

    let ws1 = ExecutionWorkspace::new(
        WorkspaceId::generate(),
        "ws1".to_string(),
        WorkspaceKind::Folder {
            path: ws1_dir.0.to_string_lossy().to_string(),
        },
        ws1_dir.0.to_string_lossy().to_string(),
    );
    let ws2 = ExecutionWorkspace::new(
        WorkspaceId::generate(),
        "ws2".to_string(),
        WorkspaceKind::Folder {
            path: ws2_dir.0.to_string_lossy().to_string(),
        },
        ws2_dir.0.to_string_lossy().to_string(),
    );

    let payload = vec![0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10, 0x20];
    let file_in_ws1 = ws1_dir.0.join("nested/doc.bin");
    fs::write(&file_in_ws1, &payload).await.unwrap();

    let file_in_ws2 = ws2_dir.0.join("other.txt");
    fs::write(&file_in_ws2, b"workspace two").await.unwrap();

    let adapter = LocalWorkspaceFilesAdapter::new();

    // 1. Contained relative & contained absolute reads succeed
    let (canon_rel, bytes_rel) = adapter
        .read_contained_file_bytes(&ws1, "nested/doc.bin", 1024)
        .await
        .unwrap()
        .expect("contained relative file");
    assert_eq!(bytes_rel, payload);
    assert_eq!(
        PathBuf::from(&canon_rel),
        fs::canonicalize(&file_in_ws1).await.unwrap()
    );

    let (canon_abs, bytes_abs) = adapter
        .read_contained_file_bytes(&ws1, &file_in_ws1.to_string_lossy(), 1024)
        .await
        .unwrap()
        .expect("contained absolute file");
    assert_eq!(canon_abs, canon_rel);
    assert_eq!(bytes_abs, payload);

    // 2. Size-limit rejection
    let oversize_err = adapter
        .read_contained_file_bytes(&ws1, "nested/doc.bin", 4)
        .await
        .unwrap_err();
    assert!(oversize_err.to_string().contains("MiB limit"));

    // 3. Parent directory '..' traversal rejection (relative and absolute)
    for bad in [
        "../other.txt",
        "nested/../../other.txt",
        &format!("{}/../other.txt", ws1_dir.0.display()),
    ] {
        let err = adapter
            .read_contained_file_bytes(&ws1, bad, 1024)
            .await
            .unwrap_err();
        assert!(err
            .to_string()
            .contains("parent directory '..' traversal is not permitted"));
    }

    // 4. Empty path & directory target rejection
    assert!(adapter
        .read_contained_file_bytes(&ws1, "   ", 1024)
        .await
        .is_err());
    let dir_err = adapter
        .read_contained_file_bytes(&ws1, "nested", 1024)
        .await
        .unwrap_err();
    assert!(dir_err
        .to_string()
        .contains("Source local_path must refer to a regular file"));

    // 5. Unrelated absolute path returns Ok(None) so multi-workspace callers can probe ws2
    let probe_ws1 = adapter
        .read_contained_file_bytes(&ws1, &file_in_ws2.to_string_lossy(), 1024)
        .await
        .unwrap();
    assert!(probe_ws1.is_none());

    let probe_ws2 = adapter
        .read_contained_file_bytes(&ws2, &file_in_ws2.to_string_lossy(), 1024)
        .await
        .unwrap();
    assert_eq!(probe_ws2.unwrap().1, b"workspace two");

    // 6. Unresolvable workspace root returns Ok(None)
    let missing_ws_path = ws1_dir
        .0
        .join("does_not_exist_root")
        .to_string_lossy()
        .to_string();
    let missing_ws = ExecutionWorkspace::new(
        WorkspaceId::generate(),
        "missing".to_string(),
        WorkspaceKind::Folder {
            path: missing_ws_path.clone(),
        },
        missing_ws_path,
    );
    assert!(adapter
        .read_contained_file_bytes(&missing_ws, "nested/doc.bin", 1024)
        .await
        .unwrap()
        .is_none());

    // 7. Relative symlink escaping workspace boundary is rejected
    #[cfg(unix)]
    {
        let escape_link = ws1_dir.0.join("nested/escape_link.txt");
        std::os::unix::fs::symlink(&file_in_ws2, &escape_link).unwrap();
        let sym_err = adapter
            .read_contained_file_bytes(&ws1, "nested/escape_link.txt", 1024)
            .await
            .unwrap_err();
        assert!(sym_err
            .to_string()
            .contains("Access denied: symlink target escapes execution workspace boundary"));
    }
}
