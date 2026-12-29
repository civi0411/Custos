use super::ResearchRepository;
use crate::domain::claim::{PassageAnchor, ResearchClaim, SourceRecord};
use custos_contracts::DomainError;
use rusqlite::params;

impl ResearchRepository {
    // Sources
    pub(crate) fn save_source_conn(
        conn: &rusqlite::Connection,
        src: &SourceRecord,
    ) -> Result<(), DomainError> {
        let authors_json = serde_json::to_string(&src.authors)
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        conn.execute(
            "INSERT INTO research_sources (
                id, source_type, title, doi, authors_json, year, content_hash, local_path, verified, abstract_text, full_text, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                doi = excluded.doi,
                authors_json = excluded.authors_json,
                year = excluded.year,
                content_hash = excluded.content_hash,
                local_path = excluded.local_path,
                verified = excluded.verified,
                abstract_text = excluded.abstract_text,
                full_text = COALESCE(excluded.full_text, research_sources.full_text)",
            params![
                src.id,
                src.source_type,
                src.title,
                src.doi,
                authors_json,
                src.year,
                src.content_hash,
                src.local_path,
                if src.verified { 1 } else { 0 },
                src.abstract_text,
                src.full_text,
                src.created_at,
            ],
        ).map_err(|e| DomainError::Validation(e.to_string()))?;

        let fts_key = format!("src:{}", src.id);
        let full_excerpt: String = src
            .full_text
            .as_deref()
            .unwrap_or("")
            .chars()
            .take(8_000)
            .collect();
        let fts_text = format!(
            "{} {} {}",
            src.title,
            src.abstract_text.as_deref().unwrap_or(""),
            full_excerpt
        );
        let _ = conn.execute(
            "DELETE FROM research_passages_fts WHERE anchor_id = ?1",
            params![fts_key],
        );
        let _ = conn.execute(
            "INSERT INTO research_passages_fts (anchor_id, source_id, text) VALUES (?1, ?2, ?3)",
            params![fts_key, src.id, fts_text],
        );

        Ok(())
    }

    pub fn save_source(&self, src: &SourceRecord) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        Self::save_source_conn(&conn, src)
    }

    pub fn save_source_in_study(
        &self,
        src: &SourceRecord,
        study_id: &str,
    ) -> Result<(), DomainError> {
        let study_id = study_id.trim();
        if study_id.is_empty() {
            return Err(DomainError::Validation("study_id cannot be empty".into()));
        }
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Self::save_source_conn(&tx, src)?;
        tx.execute(
            "UPDATE research_sources SET study_id = ?1 WHERE id = ?2",
            params![study_id, src.id],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    pub fn ingest_source_and_claim_atomic(
        &self,
        src: &SourceRecord,
        claim: &ResearchClaim,
    ) -> Result<(), DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Self::save_source_conn(&tx, src)?;
        Self::save_claim_conn(&tx, claim)?;
        tx.commit()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(())
    }

    fn row_to_source(row: &rusqlite::Row<'_>) -> rusqlite::Result<SourceRecord> {
        let authors_json: String = row.get(4)?;
        let authors: Vec<String> = serde_json::from_str(&authors_json).unwrap_or_default();
        let verified_int: i32 = row.get(8)?;

        Ok(SourceRecord {
            id: row.get(0)?,
            source_type: row.get(1)?,
            title: row.get(2)?,
            doi: row.get(3)?,
            authors,
            year: row.get(5)?,
            content_hash: row.get(6)?,
            local_path: row.get(7)?,
            verified: verified_int == 1,
            abstract_text: row.get(9)?,
            full_text: row.get(10)?,
            created_at: row.get(11)?,
        })
    }

    pub fn get_source(&self, source_id: &str) -> Result<Option<SourceRecord>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, source_type, title, doi, authors_json, year, content_hash, local_path, verified, abstract_text, full_text, created_at
                 FROM research_sources WHERE id = ?1",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut rows = stmt
            .query_map(params![source_id], Self::row_to_source)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        match rows.next() {
            Some(r) => Ok(Some(r.map_err(|e| DomainError::Validation(e.to_string()))?)),
            None => Ok(None),
        }
    }

    pub fn list_sources(&self) -> Result<Vec<SourceRecord>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, source_type, title, doi, authors_json, year, content_hash, local_path, verified, abstract_text, full_text, created_at
                 FROM research_sources ORDER BY created_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map([], Self::row_to_source)
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut res = Vec::new();
        for r in rows {
            res.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(res)
    }

    pub fn list_sources_for_study(&self, study_id: &str) -> Result<Vec<SourceRecord>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, source_type, title, doi, authors_json, year, content_hash, local_path, verified, abstract_text, full_text, created_at
                 FROM research_sources WHERE study_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![study_id.trim()], Self::row_to_source)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| DomainError::Validation(e.to_string()))
    }

    pub fn count_sources(&self, study_id: Option<&str>) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let count: i64 = match study_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(sid) => conn.query_row(
                "SELECT COUNT(*) FROM research_sources WHERE study_id = ?1",
                params![sid],
                |r| r.get(0),
            ),
            None => conn.query_row("SELECT COUNT(*) FROM research_sources", [], |r| r.get(0)),
        }
        .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(count.max(0) as usize)
    }

    // Passage Anchors
    pub fn save_anchor(&self, anchor: &PassageAnchor) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO research_passage_anchors (
                id, source_id, source_title, section_title, page_number, start_offset, end_offset, exact_text, passage_hash
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(id) DO UPDATE SET
                exact_text = excluded.exact_text,
                passage_hash = excluded.passage_hash",
            params![
                anchor.id,
                anchor.source_id,
                anchor.source_title,
                anchor.section_title,
                anchor.page_number,
                anchor.start_offset as i64,
                anchor.end_offset as i64,
                anchor.exact_text,
                anchor.passage_hash,
            ],
        ).map_err(|e| DomainError::Validation(e.to_string()))?;

        let fts_key = format!("anc:{}", anchor.id);
        let _ = conn.execute(
            "DELETE FROM research_passages_fts WHERE anchor_id = ?1",
            params![fts_key],
        );
        let _ = conn.execute(
            "INSERT INTO research_passages_fts (anchor_id, source_id, text) VALUES (?1, ?2, ?3)",
            params![fts_key, anchor.source_id, anchor.exact_text],
        );

        Ok(())
    }

    pub fn list_anchors_for_source(
        &self,
        source_id: &str,
    ) -> Result<Vec<PassageAnchor>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, source_id, source_title, section_title, page_number, start_offset, end_offset, exact_text, passage_hash
                 FROM research_passage_anchors WHERE source_id = ?1",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let rows = stmt
            .query_map(params![source_id], |row| {
                let start: i64 = row.get(5)?;
                let end: i64 = row.get(6)?;
                Ok(PassageAnchor {
                    id: row.get(0)?,
                    source_id: row.get(1)?,
                    source_title: row.get(2)?,
                    section_title: row.get(3)?,
                    page_number: row.get(4)?,
                    start_offset: start as usize,
                    end_offset: end as usize,
                    exact_text: row.get(7)?,
                    passage_hash: row.get(8)?,
                })
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let mut res = Vec::new();
        for r in rows {
            res.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(res)
    }

    pub fn get_source_hash(&self, source_id: &str) -> Result<Option<String>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare("SELECT content_hash FROM research_sources WHERE id = ?1")
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut rows = stmt
            .query_map(params![source_id], |row| row.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        match rows.next() {
            Some(r) => Ok(Some(r.map_err(|e| DomainError::Validation(e.to_string()))?)),
            None => Ok(None),
        }
    }

    pub fn get_anchor_hash(&self, anchor_id: &str) -> Result<Option<String>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare("SELECT passage_hash FROM research_passage_anchors WHERE id = ?1")
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut rows = stmt
            .query_map(params![anchor_id], |row| row.get::<_, String>(0))
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        match rows.next() {
            Some(r) => Ok(Some(r.map_err(|e| DomainError::Validation(e.to_string()))?)),
            None => Ok(None),
        }
    }

    /// Downgrades verified/sealed claims linked to any anchor of `source_id` back to `l1_cited`.
    pub fn downgrade_claims_for_source(&self, source_id: &str) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let changed = conn
            .execute(
                "UPDATE research_claims
                 SET level = 'l1_cited', sealed_proof_uri = NULL
                 WHERE level IN ('l2_verified', 'l3_sealed')
                   AND id IN (
                       SELECT l.claim_id
                       FROM research_claim_evidence_links l
                       JOIN research_passage_anchors a ON a.id = l.passage_anchor_id
                       WHERE a.source_id = ?1
                   )",
                params![source_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(changed)
    }

    /// Downgrades verified/sealed claims linked to `anchor_id` back to `l1_cited`.
    pub fn downgrade_claims_for_anchor(&self, anchor_id: &str) -> Result<usize, DomainError> {
        let conn = self.db.lock()?;
        let changed = conn
            .execute(
                "UPDATE research_claims
                 SET level = 'l1_cited', sealed_proof_uri = NULL
                 WHERE level IN ('l2_verified', 'l3_sealed')
                   AND id IN (
                       SELECT claim_id FROM research_claim_evidence_links WHERE passage_anchor_id = ?1
                   )",
                params![anchor_id],
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        Ok(changed)
    }

    /// Full-text BM25 search over indexed research sources and passages (`research_passages_fts`).
    /// Returns `(doc_id, source_id, bm25_rank, snippet)`.
    pub fn search_passages_fts(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<Vec<(String, String, f64, String)>, DomainError> {
        let tokens: Vec<String> = query
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .map(str::trim)
            .filter(|s| s.len() >= 2)
            .take(12)
            .map(|t| format!("\"{}\"", t.replace('"', "")))
            .collect();
        if tokens.is_empty() || limit == 0 {
            return Ok(Vec::new());
        }
        let fts_query = tokens.join(" OR ");
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT anchor_id, source_id, bm25(research_passages_fts) AS score, substr(text, 1, 240)
                 FROM research_passages_fts
                 WHERE research_passages_fts MATCH ?1
                 ORDER BY score ASC
                 LIMIT ?2",
            )
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let rows = stmt
            .query_map(params![fts_query, limit as i64], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, f64>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
        }
        Ok(out)
    }
}
