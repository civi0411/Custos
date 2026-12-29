//! Research Domain Pack tool declarations and governed tool execution (`<= 600` LOC guard).

use crate::{verifiers, LiteratureLookupPort, ResearchRepository};
use custos_contracts::{DomainError, Recipe, RecipeEnvironmentSpec, RecipeInput};

pub(crate) fn tool_declarations() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_lookup_paper",
                "description": "Fetch verified bibliographic metadata from Crossref DOI or arXiv by identifier.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "identifier": { "type": "string", "description": "DOI (e.g. 10.48550/arXiv.1706.03762) or arXiv ID/URL" }
                    },
                    "required": ["identifier"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_list_sources",
                "description": "List persisted literature sources in the isolated Research database (wb_research.sqlite).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "study_id": { "type": "string", "description": "Optional study ID to scope sources to a single study" }
                    }
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_save_source",
                "description": "Save a literature source record into wb_research.sqlite for citation anchoring.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "source_type": { "type": "string", "enum": ["paper", "dataset", "web", "repo"] },
                        "doi": { "type": "string" },
                        "authors": { "type": "array", "items": { "type": "string" } },
                        "year": { "type": "integer" },
                        "abstract_text": { "type": "string" },
                        "full_text": { "type": "string" }
                    },
                    "required": ["title"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_list_claims",
                "description": "List scientific claims and their L0-L3 grounding levels in wb_research.sqlite.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_propose_claim",
                "description": "Record a scientific claim in wb_research.sqlite (starts at L0Ungrounded until verified against anchored passages).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "statement": { "type": "string" },
                        "source_id": { "type": "string" },
                        "passage_text": { "type": "string", "description": "Optional exact verbatim passage quote to anchor" }
                    },
                    "required": ["statement"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_verify_claim",
                "description": "Run ALCE lexical entailment verification on a claim against anchored passages in wb_research.sqlite and promote its grounding level.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "claim_id": { "type": "string" },
                        "anchor_id": { "type": "string", "description": "Optional specific passage anchor ID" }
                    },
                    "required": ["claim_id"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_save_recipe",
                "description": "Save a reproducible research method/protocol Recipe into wb_research.sqlite (surfaces in Methods pane).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "command": { "type": "string", "description": "Deterministic command or entry script" },
                        "description": { "type": "string" },
                        "python_version": { "type": "string" },
                        "requirements": { "type": "array", "items": { "type": "string" } },
                        "outputs": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["name", "command"]
                }
            }
        }),
        serde_json::json!({
            "type": "function",
            "function": {
                "name": "research_save_synthesis_proposal",
                "description": "Save a Research-to-Coding synthesis brief linking grounded claims and recipes in wb_research.sqlite (surfaces in Synthesis pane).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "summary": { "type": "string" },
                        "claim_ids": { "type": "array", "items": { "type": "string" } },
                        "recipe_ids": { "type": "array", "items": { "type": "string" } },
                        "artifact_paths": { "type": "array", "items": { "type": "string" } },
                        "workspace_id": { "type": "string" },
                        "target_branch": { "type": "string" }
                    },
                    "required": ["title", "summary"]
                }
            }
        }),
    ]
}

pub(crate) async fn execute_tool(
    repo: Option<&ResearchRepository>,
    lookup: Option<&dyn LiteratureLookupPort>,
    tool_name: &str,
    params: &serde_json::Value,
) -> Result<serde_json::Value, DomainError> {
    let require_repo = || -> Result<&ResearchRepository, DomainError> {
        repo.ok_or_else(|| DomainError::Validation("Research repository is not attached".into()))
    };

    match tool_name {
        "research_lookup_paper" => {
            let lookup = lookup.ok_or_else(|| {
                DomainError::Validation("Research literature lookup adapter is not attached".into())
            })?;
            let id = params
                .get("identifier")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'identifier'".into()))?;
            let meta = lookup.lookup(id).await?;
            serde_json::to_value(meta).map_err(|e| DomainError::Validation(e.to_string()))
        }
        "research_list_sources" => {
            let repo = require_repo()?;
            let sources = match params
                .get("study_id")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(sid) => repo.list_sources_for_study(sid)?,
                None => repo.list_sources()?,
            };
            Ok(serde_json::json!({ "sources": sources }))
        }
        "research_save_source" => {
            let repo = require_repo()?;
            let title = params
                .get("title")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'title'".into()))?;
            let abstract_text = params
                .get("abstract_text")
                .and_then(|v| v.as_str())
                .map(String::from);
            let full_text = params
                .get("full_text")
                .and_then(|v| v.as_str())
                .map(String::from);
            let hash_input = format!(
                "{}:{}:{}",
                title,
                abstract_text.as_deref().unwrap_or(""),
                full_text.as_deref().unwrap_or("")
            );
            let src = crate::SourceRecord {
                id: custos_contracts::new_id("src"),
                source_type: params
                    .get("source_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("paper")
                    .to_string(),
                title: title.to_string(),
                doi: params.get("doi").and_then(|v| v.as_str()).map(String::from),
                authors: params
                    .get("authors")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                year: params
                    .get("year")
                    .and_then(|v| v.as_u64())
                    .map(|y| y as u32),
                content_hash: custos_contracts::digest(hash_input.as_bytes()),
                local_path: None,
                verified: false,
                abstract_text,
                full_text,
                created_at: chrono::Utc::now().timestamp(),
            };
            repo.save_source(&src)?;
            Ok(serde_json::json!({ "saved": true, "source": src }))
        }
        "research_list_claims" => {
            let repo = require_repo()?;
            Ok(serde_json::json!({ "claims": repo.list_claims()? }))
        }
        "research_propose_claim" => {
            let repo = require_repo()?;
            let statement = params
                .get("statement")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'statement'".into()))?;
            let mut claim = crate::ResearchClaim {
                id: custos_contracts::new_id("claim"),
                statement: statement.to_string(),
                level: crate::ClaimGroundingLevel::L0Ungrounded,
                confidence_score: 0.0,
                invariants: Vec::new(),
                evidence_links: Vec::new(),
                created_at: chrono::Utc::now().timestamp(),
                sealed_proof_uri: None,
            };
            if let (Some(src_id), Some(quote)) = (
                params.get("source_id").and_then(|v| v.as_str()),
                params
                    .get("passage_text")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty()),
            ) {
                use custos_contracts::pipeline::DataInvariant as _;

                let source = repo
                    .get_source(src_id)?
                    .ok_or_else(|| DomainError::NotFound {
                        kind: "research_source".into(),
                        id: src_id.to_string(),
                    })?;
                let full_text = source
                    .full_text
                    .as_deref()
                    .filter(|t| !t.is_empty())
                    .ok_or_else(|| {
                        DomainError::Validation(format!(
                            "Source '{src_id}' has no stored full_text; ingest full_text before anchoring claims"
                        ))
                    })?;
                let start_offset = full_text.find(quote).ok_or_else(|| {
                    DomainError::Validation(format!(
                        "Quoted passage was not found verbatim in full_text of source '{src_id}'"
                    ))
                })?;
                let end_offset = start_offset + quote.len();

                crate::EvidenceGroundingInvariant::new(
                    src_id,
                    &source.content_hash,
                    quote,
                    start_offset,
                    end_offset,
                )
                .with_source_text(full_text)
                .verify()?;

                let anchor = crate::PassageAnchor {
                    id: custos_contracts::new_id("anc"),
                    source_id: src_id.to_string(),
                    source_title: Some(source.title.clone()),
                    section_title: None,
                    page_number: None,
                    start_offset,
                    end_offset,
                    exact_text: quote.to_string(),
                    passage_hash: custos_contracts::digest(quote.as_bytes()),
                };
                repo.save_anchor(&anchor)?;
                claim.link_evidence(crate::ClaimEvidenceLink {
                    passage_anchor_id: anchor.id,
                    source_title: Some(source.title),
                    exact_text: Some(quote.to_string()),
                    relation: crate::EvidenceRelation::Supports,
                    rationale: "Anchored verbatim against stored source full_text".into(),
                    verified_by: "agent_proposal".into(),
                })?;
            }
            repo.save_claim(&claim)?;
            Ok(serde_json::json!({ "saved": true, "claim": claim }))
        }
        "research_verify_claim" => {
            let repo = require_repo()?;
            let claim_id = params
                .get("claim_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'claim_id'".into()))?;
            let mut claim = repo
                .list_claims()?
                .into_iter()
                .find(|c| c.id == claim_id)
                .ok_or_else(|| DomainError::NotFound {
                    kind: "research_claim".into(),
                    id: claim_id.to_string(),
                })?;
            let requested_anchor_id = params.get("anchor_id").and_then(|v| v.as_str());
            let mut matched_anchor: Option<crate::PassageAnchor> = None;
            for src in repo.list_sources()? {
                for anc in repo.list_anchors_for_source(&src.id)? {
                    let is_match = if let Some(req_id) = requested_anchor_id {
                        anc.id == req_id
                    } else {
                        claim
                            .evidence_links
                            .iter()
                            .any(|e| e.passage_anchor_id == anc.id)
                    };
                    if is_match {
                        matched_anchor = Some(anc);
                        break;
                    }
                }
                if matched_anchor.is_some() {
                    break;
                }
            }
            let engine = verifiers::AlceEntailmentEngine::new();
            let now = chrono::Utc::now().timestamp();
            let assessment = engine.assess_claim(&claim, matched_anchor.as_ref(), None, now)?;
            if assessment.status.is_passing() {
                claim.elevate_grounding(&assessment)?;
                repo.save_claim(&claim)?;
            } else if matched_anchor.is_some()
                && claim.level == crate::ClaimGroundingLevel::L0Ungrounded
            {
                claim.level = crate::ClaimGroundingLevel::L1Cited;
                claim.confidence_score = assessment.confidence_score;
                repo.save_claim(&claim)?;
            }
            Ok(serde_json::json!({
                "claim": claim,
                "assessment": assessment,
                "verification_tier": "lexical_provisional",
            }))
        }
        "research_save_recipe" => {
            let repo = require_repo()?;
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'name'".into()))?;
            let command = params
                .get("command")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'command'".into()))?;
            let mut env = RecipeEnvironmentSpec::new();
            env.python_version = params
                .get("python_version")
                .and_then(|v| v.as_str())
                .map(String::from);
            if let Some(reqs) = params.get("requirements").and_then(|v| v.as_array()) {
                env.requirements = reqs
                    .iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect();
            }
            let mut recipe = Recipe::new(name, command, env);
            if let Some(desc) = params.get("description").and_then(|v| v.as_str()) {
                recipe = recipe.with_description(desc);
            }
            if let Some(inputs) = params.get("inputs").and_then(|v| v.as_array()) {
                for inp in inputs {
                    if let (Some(n), Some(uri)) = (
                        inp.get("name").and_then(|v| v.as_str()),
                        inp.get("source_uri").and_then(|v| v.as_str()),
                    ) {
                        recipe = recipe.with_input(RecipeInput {
                            name: n.to_string(),
                            source_uri: uri.to_string(),
                            required: inp
                                .get("required")
                                .and_then(|v| v.as_bool())
                                .unwrap_or(true),
                        });
                    }
                }
            }
            if let Some(outputs) = params.get("outputs").and_then(|v| v.as_array()) {
                for out in outputs.iter().filter_map(|v| v.as_str()) {
                    recipe = recipe.with_output(out);
                }
            }
            repo.save_recipe(&recipe)?;
            Ok(serde_json::json!({ "saved": true, "recipe": recipe }))
        }
        "research_save_synthesis_proposal" => {
            let repo = require_repo()?;
            let title = params
                .get("title")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'title'".into()))?;
            let summary = params
                .get("summary")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Validation("Missing 'summary'".into()))?;

            let claim_ids: Vec<String> = params
                .get("claim_ids")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let recipe_ids: Vec<String> = params
                .get("recipe_ids")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();

            let all_claims = repo.list_claims()?;
            let claims: Vec<crate::ClaimHandoffSummary> = all_claims
                .into_iter()
                .filter(|c| claim_ids.is_empty() || claim_ids.iter().any(|id| id == &c.id))
                .take(20)
                .map(|c| crate::ClaimHandoffSummary {
                    claim_id: c.id,
                    statement: c.statement,
                    level: c.level,
                    confidence_score: c.confidence_score,
                    has_fresh_review: c.level >= crate::ClaimGroundingLevel::L2Verified,
                    sealed_proof_uri: c.sealed_proof_uri,
                })
                .collect();

            let all_recipes = repo.list_recipes()?;
            let recipes: Vec<crate::RecipeHandoffSummary> = all_recipes
                .into_iter()
                .filter(|r| recipe_ids.is_empty() || recipe_ids.iter().any(|id| id == &r.id))
                .take(10)
                .map(|r| crate::RecipeHandoffSummary {
                    recipe_id: r.id,
                    name: r.name,
                    command: r.command,
                    inputs_count: r.inputs.len(),
                    outputs: r.outputs,
                })
                .collect();

            let artifact_paths: Vec<String> = params
                .get("artifact_paths")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();

            let proposal = crate::ResearchSynthesisProposal::new(
                title,
                summary,
                claims,
                recipes,
                artifact_paths,
                params
                    .get("workspace_id")
                    .and_then(|v| v.as_str())
                    .map(String::from),
                params
                    .get("target_branch")
                    .and_then(|v| v.as_str())
                    .map(String::from),
            )?;
            repo.save_synthesis_proposal(&proposal)?;
            Ok(serde_json::json!({ "saved": true, "proposal": proposal }))
        }
        _ => Err(DomainError::Validation(format!(
            "Unsupported research tool: '{tool_name}'"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_repo_with_source(full_text: Option<&str>) -> ResearchRepository {
        let db = crate::repository::DbConnection::open_in_memory().unwrap();
        let repo = ResearchRepository::new(db);
        let src = crate::SourceRecord {
            id: "src_1".into(),
            source_type: "paper".into(),
            title: "Attention Is All You Need".into(),
            doi: None,
            authors: vec!["Vaswani et al.".into()],
            year: Some(2017),
            content_hash: "sha256_src_1".into(),
            local_path: None,
            verified: true,
            abstract_text: None,
            full_text: full_text.map(str::to_string),
            created_at: 1_700_000_000,
        };
        repo.save_source(&src).unwrap();
        repo
    }

    #[tokio::test]
    async fn propose_claim_computes_real_full_text_offsets() {
        let full = "Intro paragraph. The dominant sequence transduction models achieve BLEU 28.4 on WMT 2014.";
        let repo = test_repo_with_source(Some(full));
        let quote = "achieve BLEU 28.4 on WMT 2014";
        let expected_start = full.find(quote).unwrap();

        let res = execute_tool(
            Some(&repo),
            None,
            "research_propose_claim",
            &serde_json::json!({
                "statement": "Model achieves BLEU 28.4 on WMT 2014",
                "source_id": "src_1",
                "passage_text": quote,
            }),
        )
        .await
        .unwrap();

        assert_eq!(res["saved"], true);
        let anchors = repo.list_anchors_for_source("src_1").unwrap();
        assert_eq!(anchors.len(), 1);
        assert_eq!(anchors[0].start_offset, expected_start);
        assert_eq!(anchors[0].end_offset, expected_start + quote.len());
        assert_eq!(&full[anchors[0].start_offset..anchors[0].end_offset], quote);
    }

    #[tokio::test]
    async fn propose_claim_rejects_fabricated_quote_or_missing_source() {
        let repo = test_repo_with_source(Some("Real experimental results only."));

        let bad_quote = execute_tool(
            Some(&repo),
            None,
            "research_propose_claim",
            &serde_json::json!({
                "statement": "Fabricated claim",
                "source_id": "src_1",
                "passage_text": "completely made up quote",
            }),
        )
        .await;
        assert!(matches!(bad_quote, Err(DomainError::Validation(_))));

        let missing_src = execute_tool(
            Some(&repo),
            None,
            "research_propose_claim",
            &serde_json::json!({
                "statement": "Claim with missing source",
                "source_id": "src_missing",
                "passage_text": "Real experimental",
            }),
        )
        .await;
        assert!(matches!(missing_src, Err(DomainError::NotFound { .. })));
    }
}
