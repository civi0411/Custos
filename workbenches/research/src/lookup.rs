//! Academic Paper Metadata Auto-Lookup Port and HTTP Adapter (arXiv Atom + Crossref DOI).

use async_trait::async_trait;
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Canonical metadata returned for an academic paper lookup.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LiteratureMetadata {
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub url: String,
    pub abstract_text: Option<String>,
    pub source_type: String,
}

/// Hexagonal port for resolving academic paper metadata by DOI or arXiv identifier.
#[async_trait]
pub trait LiteratureLookupPort: Send + Sync {
    async fn lookup(&self, identifier: &str) -> Result<LiteratureMetadata, DomainError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PaperIdentifier {
    Arxiv(String),
    Doi(String),
}

fn percent_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 12);
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

fn is_modern_arxiv_id(s: &str) -> bool {
    let base = match s.rsplit_once('v') {
        Some((b, ver)) if !ver.is_empty() && ver.bytes().all(|c| c.is_ascii_digit()) => b,
        _ => s,
    };
    let Some((yymm, seq)) = base.split_once('.') else {
        return false;
    };
    yymm.len() == 4
        && yymm.bytes().all(|c| c.is_ascii_digit())
        && (4..=5).contains(&seq.len())
        && seq.bytes().all(|c| c.is_ascii_digit())
}

fn is_legacy_arxiv_id(s: &str) -> bool {
    let base = match s.rsplit_once('v') {
        Some((b, ver)) if !ver.is_empty() && ver.bytes().all(|c| c.is_ascii_digit()) => b,
        _ => s,
    };
    let Some((cat, seq)) = base.split_once('/') else {
        return false;
    };
    !cat.is_empty()
        && cat
            .bytes()
            .all(|c| c.is_ascii_alphabetic() || c == b'-' || c == b'.')
        && seq.len() == 7
        && seq.bytes().all(|c| c.is_ascii_digit())
}

pub fn parse_paper_identifier(raw: &str) -> Result<PaperIdentifier, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(DomainError::Validation(
            "Missing or empty 'identifier' parameter".into(),
        ));
    }
    let lower = trimmed.to_ascii_lowercase();

    for marker in ["arxiv.org/abs/", "arxiv.org/pdf/"] {
        if let Some(pos) = lower.find(marker) {
            let after = &trimmed[pos + marker.len()..];
            let clean = after
                .split(['?', '#'])
                .next()
                .unwrap_or("")
                .trim_matches('/')
                .trim_end_matches(".pdf");
            if is_modern_arxiv_id(clean) || is_legacy_arxiv_id(clean) {
                return Ok(PaperIdentifier::Arxiv(clean.to_string()));
            }
        }
    }

    if lower.starts_with("arxiv:") {
        let candidate = trimmed[6..]
            .trim()
            .trim_matches('/')
            .trim_end_matches(".pdf");
        if is_modern_arxiv_id(candidate) || is_legacy_arxiv_id(candidate) {
            return Ok(PaperIdentifier::Arxiv(candidate.to_string()));
        }
        return Err(DomainError::Validation(format!(
            "Invalid arXiv identifier '{candidate}'"
        )));
    }

    if is_modern_arxiv_id(trimmed) {
        return Ok(PaperIdentifier::Arxiv(trimmed.to_string()));
    }

    let mut doi = trimmed;
    for prefix in [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi:",
    ] {
        if doi.len() > prefix.len() && doi[..prefix.len()].eq_ignore_ascii_case(prefix) {
            doi = doi[prefix.len()..].trim();
            break;
        }
    }
    if doi.starts_with("10.") && doi.contains('/') {
        return Ok(PaperIdentifier::Doi(doi.to_string()));
    }

    Err(DomainError::Validation(format!(
        "Unrecognized paper identifier '{trimmed}'; provide a valid DOI (10.xxxx/...) or arXiv ID (e.g. 2301.07041)"
    )))
}

fn decode_xml_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn strip_xml_jats_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    let mut tag_buf = String::new();
    for ch in raw.chars() {
        if ch == '<' {
            in_tag = true;
            tag_buf.clear();
        } else if ch == '>' && in_tag {
            in_tag = false;
            let t = tag_buf.trim().to_ascii_lowercase();
            if matches!(
                t.as_str(),
                "/p" | "/jats:p" | "/title" | "/jats:title" | "br" | "br/"
            ) {
                out.push(' ');
            }
        } else if in_tag {
            tag_buf.push(ch);
        } else {
            out.push(ch);
        }
    }
    collapse_ws(&decode_xml_entities(&out))
}

fn extract_xml_tag<'a>(block: &'a str, tag: &str) -> Option<&'a str> {
    let open_exact = format!("<{tag}>");
    let open_attr = format!("<{tag} ");
    let close = format!("</{tag}>");
    let start_content = if let Some(idx) = block.find(&open_exact) {
        idx + open_exact.len()
    } else {
        let idx = block.find(&open_attr)?;
        let rest = &block[idx + open_attr.len()..];
        idx + open_attr.len() + rest.find('>')? + 1
    };
    let tail = &block[start_content..];
    let end = tail.find(&close)?;
    Some(&tail[..end])
}

pub fn parse_arxiv_atom(xml: &str, requested_id: &str) -> Result<LiteratureMetadata, DomainError> {
    let Some(entry) = extract_xml_tag(xml, "entry") else {
        return Err(DomainError::NotFound {
            kind: "ArxivPaper".into(),
            id: requested_id.to_string(),
        });
    };
    let raw_title = extract_xml_tag(entry, "title").unwrap_or("").trim();
    let title = collapse_ws(&decode_xml_entities(raw_title));
    let entry_id = extract_xml_tag(entry, "id").unwrap_or("");
    if title.is_empty() || (title == "Error" && entry_id.contains("api/errors")) {
        return Err(DomainError::NotFound {
            kind: "ArxivPaper".into(),
            id: requested_id.to_string(),
        });
    }

    let mut authors = Vec::new();
    let mut scan = entry;
    while let Some(pos) = scan.find("<author>") {
        let after = &scan[pos + 8..];
        let Some(end) = after.find("</author>") else {
            break;
        };
        if let Some(name) = extract_xml_tag(&after[..end], "name") {
            let clean = collapse_ws(&decode_xml_entities(name));
            if !clean.is_empty() {
                authors.push(clean);
            }
        }
        scan = &after[end + 9..];
    }

    let year = extract_xml_tag(entry, "published")
        .and_then(|p| p.trim().get(0..4))
        .and_then(|y| y.parse::<i32>().ok());
    let abstract_text = extract_xml_tag(entry, "summary")
        .map(|s| collapse_ws(&decode_xml_entities(s)))
        .filter(|s| !s.is_empty());
    let doi = extract_xml_tag(entry, "arxiv:doi")
        .map(|d| collapse_ws(&decode_xml_entities(d)))
        .filter(|d| !d.is_empty());

    Ok(LiteratureMetadata {
        title,
        authors,
        year,
        doi,
        url: format!("https://arxiv.org/abs/{requested_id}"),
        abstract_text,
        source_type: "paper".into(),
    })
}

fn extract_crossref_year(msg: &serde_json::Value) -> Option<i32> {
    for key in ["issued", "published-print", "published-online", "created"] {
        if let Some(yr) = msg
            .get(key)
            .and_then(|v| v.get("date-parts"))
            .and_then(|v| v.as_array())
            .and_then(|outer| outer.first())
            .and_then(|inner| inner.as_array())
            .and_then(|parts| parts.first())
            .and_then(|y| y.as_i64())
        {
            if (1000..=9999).contains(&yr) {
                return Some(yr as i32);
            }
        }
    }
    None
}

pub fn parse_crossref_work(
    json: &serde_json::Value,
    requested_doi: &str,
) -> Result<LiteratureMetadata, DomainError> {
    let msg = json.get("message").unwrap_or(json);
    let raw_title = msg
        .get("title")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let title = strip_xml_jats_tags(raw_title);
    if title.is_empty() {
        return Err(DomainError::Validation(format!(
            "Crossref record for '{requested_doi}' has no title"
        )));
    }

    let authors: Vec<String> = msg
        .get("author")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| {
                    let given = a.get("given").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let family = a
                        .get("family")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    let combined = format!("{given} {family}").trim().to_string();
                    if !combined.is_empty() {
                        Some(combined)
                    } else {
                        a.get("name")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    let year = extract_crossref_year(msg);
    let doi = msg
        .get("DOI")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(requested_doi)
        .to_string();
    let abstract_text = msg
        .get("abstract")
        .and_then(|v| v.as_str())
        .map(strip_xml_jats_tags)
        .filter(|s| !s.is_empty());

    Ok(LiteratureMetadata {
        title,
        authors,
        year,
        url: format!("https://doi.org/{doi}"),
        doi: Some(doi),
        abstract_text,
        source_type: "paper".into(),
    })
}

async fn fetch_arxiv_metadata(
    client: &reqwest::Client,
    id: &str,
) -> Result<LiteratureMetadata, DomainError> {
    let url = format!(
        "https://export.arxiv.org/api/query?id_list={}",
        percent_encode(id)
    );
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| DomainError::Validation(format!("arXiv lookup request failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(DomainError::Validation(format!(
            "arXiv API returned HTTP {}",
            resp.status()
        )));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| DomainError::Validation(format!("Failed reading arXiv response: {e}")))?;
    parse_arxiv_atom(&body, id)
}

/// Production HTTP adapter querying arXiv Atom and Crossref REST endpoints.
#[derive(Clone)]
pub struct HttpLiteratureLookupAdapter {
    client: Option<reqwest::Client>,
}

impl Default for HttpLiteratureLookupAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl HttpLiteratureLookupAdapter {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("Custos-Research/0.1")
            .build()
            .ok();
        Self { client }
    }
}

#[async_trait]
impl LiteratureLookupPort for HttpLiteratureLookupAdapter {
    async fn lookup(&self, identifier: &str) -> Result<LiteratureMetadata, DomainError> {
        let parsed = parse_paper_identifier(identifier)?;
        let client = self.client.as_ref().ok_or_else(|| {
            DomainError::Validation("HTTP client initialization unavailable".into())
        })?;

        tracing::debug!(identifier, "Resolving academic literature metadata");

        match parsed {
            PaperIdentifier::Arxiv(id) => fetch_arxiv_metadata(client, &id).await,
            PaperIdentifier::Doi(doi) => {
                let url = format!("https://api.crossref.org/works/{}", percent_encode(&doi));
                match client.get(&url).send().await {
                    Ok(resp) if resp.status().is_success() => {
                        let val = resp.json::<serde_json::Value>().await.map_err(|e| {
                            DomainError::Validation(format!("Invalid Crossref JSON response: {e}"))
                        })?;
                        parse_crossref_work(&val, &doi)
                    }
                    Ok(resp)
                        if resp.status().as_u16() == 404
                            && doi.to_ascii_lowercase().starts_with("10.48550/arxiv.") =>
                    {
                        let arxiv_id = &doi["10.48550/arxiv.".len()..];
                        fetch_arxiv_metadata(client, arxiv_id).await
                    }
                    Ok(resp) => Err(DomainError::Validation(format!(
                        "Crossref lookup failed for DOI '{doi}' with HTTP {}",
                        resp.status()
                    ))),
                    Err(e) => Err(DomainError::Validation(format!(
                        "Crossref lookup request failed: {e}"
                    ))),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_arxiv_and_doi_identifiers() {
        assert_eq!(
            parse_paper_identifier("  1706.03762 "),
            Ok(PaperIdentifier::Arxiv("1706.03762".into()))
        );
        assert_eq!(
            parse_paper_identifier("arXiv:2301.07041v2"),
            Ok(PaperIdentifier::Arxiv("2301.07041v2".into()))
        );
        assert_eq!(
            parse_paper_identifier("https://arxiv.org/pdf/2402.12345v1.pdf"),
            Ok(PaperIdentifier::Arxiv("2402.12345v1".into()))
        );
        assert_eq!(
            parse_paper_identifier("https://arxiv.org/abs/1706.03762"),
            Ok(PaperIdentifier::Arxiv("1706.03762".into()))
        );
        assert_eq!(
            parse_paper_identifier("https://doi.org/10.1038/nature14539"),
            Ok(PaperIdentifier::Doi("10.1038/nature14539".into()))
        );
        assert_eq!(
            parse_paper_identifier("http://dx.doi.org/10.1145/3292500.3330701"),
            Ok(PaperIdentifier::Doi("10.1145/3292500.3330701".into()))
        );
        assert_eq!(
            parse_paper_identifier("DOI:10.1109/CVPR.2016.90"),
            Ok(PaperIdentifier::Doi("10.1109/CVPR.2016.90".into()))
        );
        assert!(parse_paper_identifier("").is_err());
        assert!(parse_paper_identifier("not-a-paper-id").is_err());
    }

    #[test]
    fn parses_arxiv_atom_entry_cleanly() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
          <title>ArXiv Query: search_query=&amp;id_list=1706.03762</title>
          <entry>
            <id>http://arxiv.org/abs/1706.03762v7</id>
            <published>2017-06-12T17:57:34Z</published>
            <title>Attention Is All
              You Need</title>
            <summary>
              The dominant sequence transduction models are based on complex
              recurrent or convolutional neural networks.
            </summary>
            <author><name>Ashish Vaswani</name></author>
            <author><name>Noam Shazeer</name></author>
            <arxiv:doi xmlns:arxiv="http://arxiv.org/schemas/atom">10.48550/arXiv.1706.03762</arxiv:doi>
          </entry>
        </feed>"#;
        let parsed = parse_arxiv_atom(xml, "1706.03762").unwrap();
        assert_eq!(parsed.title, "Attention Is All You Need");
        assert_eq!(parsed.authors, vec!["Ashish Vaswani", "Noam Shazeer"]);
        assert_eq!(parsed.year, Some(2017));
        assert_eq!(parsed.doi.as_deref(), Some("10.48550/arXiv.1706.03762"));
        assert_eq!(parsed.url, "https://arxiv.org/abs/1706.03762");
        assert_eq!(parsed.source_type, "paper");
        assert!(parsed
            .abstract_text
            .as_deref()
            .unwrap()
            .starts_with("The dominant sequence transduction models"));
    }

    #[test]
    fn parses_crossref_json_and_strips_jats_xml() {
        let sample = serde_json::json!({
            "status": "ok",
            "message": {
                "DOI": "10.1038/nature14539",
                "title": ["Deep learning"],
                "author": [
                    { "given": "Yann", "family": "LeCun" },
                    { "given": "Yoshua", "family": "Bengio" },
                    { "given": "Geoffrey", "family": "Hinton" }
                ],
                "published-print": { "date-parts": [[2015, 5, 28]] },
                "abstract": "<jats:title>Abstract</jats:title><jats:p>Deep learning allows <jats:italic>computational</jats:italic> models &amp; representations.</jats:p>"
            }
        });
        let parsed = parse_crossref_work(&sample, "10.1038/nature14539").unwrap();
        assert_eq!(parsed.title, "Deep learning");
        assert_eq!(
            parsed.authors,
            vec!["Yann LeCun", "Yoshua Bengio", "Geoffrey Hinton"]
        );
        assert_eq!(parsed.year, Some(2015));
        assert_eq!(parsed.doi.as_deref(), Some("10.1038/nature14539"));
        assert_eq!(parsed.url, "https://doi.org/10.1038/nature14539");
        assert_eq!(
            parsed.abstract_text.as_deref(),
            Some("Abstract Deep learning allows computational models & representations.")
        );
    }
}
