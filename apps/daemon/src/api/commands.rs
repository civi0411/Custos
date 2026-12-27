//! Command admission and classification helpers.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MethodKind {
    Read,
    Mutation,
}

/// Classify an API method as Read or Mutation via the canonical protocol `MethodSpec` registry.
pub fn classify_method(method: &str) -> MethodKind {
    match custos_protocol::local_api::classify_rpc_access(method) {
        custos_protocol::local_api::RpcAccessKind::Read => MethodKind::Read,
        custos_protocol::local_api::RpcAccessKind::Mutation => MethodKind::Mutation,
    }
}

fn write_canonical_json(value: &serde_json::Value, out: &mut String) {
    match value {
        serde_json::Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (idx, k) in keys.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                if let Ok(encoded_k) = serde_json::to_string(k) {
                    out.push_str(&encoded_k);
                }
                out.push(':');
                write_canonical_json(&map[*k], out);
            }
            out.push('}');
        }
        serde_json::Value::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical_json(item, out);
            }
            out.push(']');
        }
        scalar => {
            if let Ok(encoded) = serde_json::to_string(scalar) {
                out.push_str(&encoded);
            }
        }
    }
}

/// Compute a canonical fingerprint digest for command deduplication.
/// Recursively sorts object keys (independent of `serde_json` `preserve_order`)
/// and strips top-level client metadata such as `command_id` / `request_id`.
pub fn compute_command_fingerprint(params: &serde_json::Value) -> String {
    let mut canonical_json = String::new();
    match params {
        serde_json::Value::Object(map) => {
            let filtered = serde_json::Value::Object(
                map.iter()
                    .filter(|(k, _)| k.as_str() != "command_id" && k.as_str() != "request_id")
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect(),
            );
            write_canonical_json(&filtered, &mut canonical_json);
        }
        other => write_canonical_json(other, &mut canonical_json),
    }
    custos_contracts::digest(canonical_json.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_method() {
        assert_eq!(classify_method("v1.ping"), MethodKind::Read);
        assert_eq!(classify_method("v1.health"), MethodKind::Read);
        assert_eq!(classify_method("v1.tasks.list"), MethodKind::Read);
        assert_eq!(classify_method("v1.tasks.get"), MethodKind::Read);
        assert_eq!(classify_method("v1.workspace.files.read"), MethodKind::Read);
        assert_eq!(classify_method("v1.notes.history"), MethodKind::Read);

        assert_eq!(classify_method("v1.tasks.create"), MethodKind::Mutation);
        assert_eq!(classify_method("v1.tasks.cancel"), MethodKind::Mutation);
        assert_eq!(classify_method("v1.terminal.spawn"), MethodKind::Mutation);
        assert_eq!(
            classify_method("v1.workspace.files.write"),
            MethodKind::Mutation
        );
        assert_eq!(
            classify_method("v1.workspace.files.search"),
            MethodKind::Read
        );
        assert_eq!(
            classify_method("v1.research.sources.lookup"),
            MethodKind::Read
        );
        assert_eq!(classify_method("v1.pairing.lan.status"), MethodKind::Read);
        assert_eq!(
            classify_method("v1.workspace.files.create_dir"),
            MethodKind::Mutation
        );
        assert_eq!(
            classify_method("v1.workspace.files.rename"),
            MethodKind::Mutation
        );
        assert_eq!(
            classify_method("v1.workspace.files.delete"),
            MethodKind::Mutation
        );
        assert_eq!(
            classify_method("v1.quant.market.fetch_public"),
            MethodKind::Mutation
        );
        assert_eq!(
            classify_method("v1.pairing.lan.toggle"),
            MethodKind::Mutation
        );
    }

    #[test]
    fn test_compute_command_fingerprint() {
        let p1 = serde_json::json!({
            "command_id": "cmd-1",
            "title": "Build feature",
            "contract": "coding"
        });
        let p2 = serde_json::json!({
            "command_id": "cmd-2",
            "title": "Build feature",
            "contract": "coding"
        });
        let p3 = serde_json::json!({
            "command_id": "cmd-1",
            "title": "Different feature",
            "contract": "coding"
        });

        assert_eq!(
            compute_command_fingerprint(&p1),
            compute_command_fingerprint(&p2)
        );
        assert_ne!(
            compute_command_fingerprint(&p1),
            compute_command_fingerprint(&p3)
        );

        let reordered_a = serde_json::json!({"z": 1, "nested": {"b": true, "a": 2}, "a": "x"});
        let reordered_b = serde_json::json!({"a": "x", "nested": {"a": 2, "b": true}, "z": 1});
        assert_eq!(
            compute_command_fingerprint(&reordered_a),
            compute_command_fingerprint(&reordered_b)
        );
    }
}
