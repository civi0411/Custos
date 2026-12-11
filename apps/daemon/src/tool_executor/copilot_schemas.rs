//! JSON tool schema declarations for native Copilot, Blackboard & Dataset tools.

pub(crate) fn native_copilot_tool_schemas() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "save_note",
                "description": "Save a persistent markdown note in the user's Custos Notes library.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "tags": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "list_notes",
                "description": "List saved notes in the user's Custos Notes library.",
                "parameters": {
                    "type": "object",
                    "properties": { "limit": { "type": "integer" } }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "save_draft",
                "description": "Save a draft document, email, schedule, or note in the user's Drafts workbench. Pass `draft_id` to refine/update an existing draft in-place.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "draft_id": { "type": "string", "description": "Optional existing draft_id to update in-place" },
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "kind": { "type": "string", "enum": ["email", "document", "schedule", "note"] },
                        "recipient": { "type": "string" }
                    },
                    "required": ["content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "queue_outbox",
                "description": "Queue an external or governed action in the user's Outbox for explicit approval before delivery.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" },
                        "recipient": { "type": "string", "description": "e.g. mcp://server/tool, https://..., or sandbox://draft_review" }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "propose_memory",
                "description": "Propose a personal fact or preference to the user's Memory inbox for approval.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "subject": { "type": "string" },
                        "predicate": { "type": "string" },
                        "object": { "type": "string" }
                    },
                    "required": ["subject", "predicate", "object"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "recall_memory",
                "description": "Search the user's approved Personal Memory for relevant facts and context.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "limit": { "type": "integer" }
                    },
                    "required": ["query"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "search_conversation",
                "description": "Search compacted earlier turns of the current conversation via BM25 full-text search when prior details were evicted from the active context window.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "Keywords or exact identifiers from earlier turns" },
                        "limit": { "type": "integer", "description": "Maximum matching turns to return (default 6, max 20)" }
                    },
                    "required": ["query"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "present_ui",
                "description": "Render an interactive declarative UI widget directly inside chat (data_table, metric_grid, checklist, chart, code_diff, or json_tree).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "surface_type": { "type": "string", "enum": ["data_table", "metric_grid", "checklist", "chart", "code_diff", "json_tree"] },
                        "title": { "type": "string" },
                        "columns": { "type": "array", "items": { "type": "string" } },
                        "rows": { "type": "array", "items": { "type": "array" } },
                        "items": { "type": "array", "items": { "type": "object" } },
                        "chart_kind": { "type": "string", "enum": ["bar", "line", "area"] },
                        "labels": { "type": "array", "items": { "type": "string" } },
                        "series": { "type": "array", "items": { "type": "object" } },
                        "path": { "type": "string" },
                        "unified_diff": { "type": "string" },
                        "data": {},
                        "action_label": { "type": "string" }
                    },
                    "required": ["surface_type", "title"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "present_workbench_view",
                "description": "Proactively dock or navigate an opposing workbench panel in the Spatial Orca Workspace (e.g., tearsheet after backtest, findings after research verify, diff after coding patch, or a localhost preview URL).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "workbench_id": { "type": "string", "enum": ["quant", "research", "coding", "copilot"] },
                        "tab": { "type": "string", "description": "Target tab id (e.g. 'tearsheet', 'execution', 'risk_audit', 'findings', 'notebook', 'artifacts', 'workspace', 'diff', 'drafts', 'outbox')" },
                        "resource_id": { "type": "string", "description": "Optional strategy_id, claim_id, cell_id, draft_id, or artifact_id to focus" },
                        "url": { "type": "string", "description": "Optional localhost/dev server preview URL to surface" },
                        "title": { "type": "string", "description": "Optional display title for the docked panel" },
                        "placement": { "type": "string", "enum": ["split_right", "replace"], "default": "split_right" }
                    },
                    "required": ["workbench_id", "tab"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "publish_artifact",
                "description": "Publish or update a substantial standalone Artifact on Sovereign Stage (interactive React/TSX component, HTML/JS app, SVG graphic, Mermaid diagram, Markdown report, CSV dataset slice, Diff patch, or syntax-highlighted Code). Use present_ui instead for compact inline widgets (<= 1 control row). Reuse the same artifact_id on follow-up edits to increment versions.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "artifact_id": { "type": "string", "description": "Stable kebab-case slug (e.g. 'pricing-calculator'); reuse when updating." },
                        "title": { "type": "string", "description": "Short descriptive title shown in the Stage header." },
                        "kind": { "type": "string", "enum": ["html", "react", "svg", "mermaid", "markdown", "code", "csv", "diff"] },
                        "domain": { "type": "string", "description": "Optional pod-owned domain tag (e.g. 'coding.component', 'quant.tearsheet', 'research.evidence_table', 'assistant.draft')." },
                        "content": { "type": "string", "description": "Complete self-contained content (max 1 MiB)." },
                        "language": { "type": "string", "description": "Optional language tag when kind='code' (e.g. 'tsx', 'python', 'rust')." },
                        "digest": { "type": "string", "description": "Optional <= 1024-char self-contained summary capsule." },
                        "structured": { "type": "object", "description": "Optional domain-typed JSON payload (max 256 KiB)." },
                        "source_urr": { "type": "string", "description": "Optional URR handle pointing to backing pod data." },
                        "parent_artifact_id": { "type": "string", "description": "Optional parent artifact_id for cross-artifact lineage edges." }
                    },
                    "required": ["artifact_id", "title", "kind", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "publish_blackboard_artifact",
                "description": "Publish a typed multi-agent Shared Blackboard artifact (plan_spec, interface_contract, code_patch, test_verdict, research_evidence, or dataset_handle) so Boss and Specialist Bots coordinate via structured cards and URR handles.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "artifact_id": { "type": "string", "description": "Optional stable ID to revise an existing blackboard card" },
                        "kind": { "type": "string", "enum": ["plan_spec", "interface_contract", "code_patch", "test_verdict", "research_evidence", "dataset_handle"] },
                        "title": { "type": "string", "description": "Concise card title" },
                        "summary": { "type": "string", "description": "1-2 sentence handoff summary injected into teammate Blackboard spill_refs" },
                        "content": { "type": "string", "description": "Full structured spec, interface contract, unified diff, test verdict, citation evidence, or DatasetHandle JSON" },
                        "room_id": { "type": "string", "description": "Optional room/thread ID override" },
                        "workspace_id": { "type": "string", "description": "Optional workspace ID override" }
                    },
                    "required": ["kind", "title", "summary", "content"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "read_blackboard_artifact",
                "description": "Read the full structured content of a Shared Blackboard card by its artifact_id (e.g. '#bb_...' referenced in spill_refs) or list recent cards for the current task/room.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "artifact_id": { "type": "string", "description": "Exact blackboard artifact ID (with or without leading '#')" },
                        "kind": { "type": "string", "description": "Optional kind filter when listing cards" },
                        "limit": { "type": "integer", "description": "Max cards to return when listing (default 8)" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "dataset_list",
                "description": "List persisted Gold/Silver datasets and their URR handles in an isolated workbench dataset store (quant, research, coding, or assistant).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "workbench_id": { "type": "string", "enum": ["quant", "research", "coding", "assistant"], "description": "Target workbench dataset store (default: research)" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "dataset_inspect",
                "description": "Inspect metadata, schema, row count, SHA-256 digest, and temporal bounds of a dataset by URR handle (urr://<wb>/dataset/<id>#<sha256>) or dataset_id.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "urr": { "type": "string", "description": "Full URR handle from a Blackboard dataset_handle card (e.g. urr://quant/dataset/bars_aapl#<sha256>)" },
                        "dataset_id": { "type": "string", "description": "Dataset ID if URR is not supplied" },
                        "workbench_id": { "type": "string", "description": "Workbench ID when using dataset_id without URR (default: research)" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "ask_user",
                "description": "Pause and ask the owner one or more structured multiple-choice questions inside the Approval/Decision Dock before proceeding.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "Short heading for the decision card" },
                        "summary": { "type": "string", "description": "Brief context explaining why input is needed" },
                        "questions": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "prompt": { "type": "string" },
                                    "multi_select": { "type": "boolean" },
                                    "options": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": { "type": "string" },
                                                "label": { "type": "string" },
                                                "recommended": { "type": "boolean" }
                                            },
                                            "required": ["id", "label"]
                                        }
                                    }
                                },
                                "required": ["id", "prompt", "options"]
                            }
                        }
                    },
                    "required": ["questions"]
                }
            }
        }),
    ]
}
