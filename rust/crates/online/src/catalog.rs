//! Catalog query operations (public API contract v1).
//!
//! This module is the HTTP client for the online catalog contract defined in
//! `docs/architecture/catalog/api-contract.md`. The JSON Schemas under
//! `docs/architecture/catalog/schemas/` are the machine-readable source of
//! truth; the DTOs here mirror them (camelCase wire fields, unknown fields
//! ignored for v1 forward compatibility). Mapping to the local domain model
//! belongs to the TypeScript gateway mapper (`NET-005`).

use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::config::CatalogConfig;

/// Catalog search query parameters (`GET /catalog/v1/contents`).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogQuery {
    /// Free-text search term (case-insensitive partial match).
    pub q: Option<String>,
    /// Category filter (exact match).
    pub category: Option<String>,
    /// Tag filter (exact match against any tag).
    pub tag: Option<String>,
    /// Platform filter (exact match against any platform).
    pub platform: Option<String>,
    /// Page size (1–100).
    pub limit: Option<u32>,
    /// Page offset (0+).
    pub offset: Option<u32>,
}

/// A published catalog entry (`catalog-entry.schema.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntryDto {
    /// Stable slug identifier of the published content.
    pub content_id: String,
    /// Publication revision (monotonically increasing, immutable per value).
    pub revision: u32,
    /// Content type (`preset` / `script` / `plugin` / `footage`).
    #[serde(rename = "type")]
    pub kind: String,
    /// Display title.
    pub title: String,
    /// Optional description.
    pub description: Option<String>,
    /// Optional category.
    pub category: Option<String>,
    /// Optional tags.
    pub tags: Option<Vec<String>>,
    /// Host platforms this content supports. The old single-value `platform`
    /// field is replaced by this array; never depend on the first element.
    pub platforms: Vec<String>,
    /// Optional app version compatibility bounds.
    pub compatibility: Option<CatalogCompatibilityDto>,
    /// Optional publisher identity (ADR-0009). Present only on
    /// community-published entries; official Git-managed entries omit it.
    /// This provenance marker is also the distribution-form signal: every
    /// community entry distributes an ADR-0009 package archive, while
    /// official entries serve loose catalog files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub creator_id: Option<String>,
    /// Author display metadata (required).
    pub author: CatalogAuthorDto,
    /// License metadata (required).
    pub license: CatalogLicenseDto,
    /// Distribution files with integrity data.
    pub files: Vec<CatalogFileDto>,
    /// Optional thumbnail URL.
    pub thumbnail_url: Option<String>,
    /// Publication timestamp (ISO 8601).
    pub published_at: String,
}

/// App version compatibility bounds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCompatibilityDto {
    /// Minimum supported app version.
    pub min_app_version: Option<String>,
    /// Maximum supported app version.
    pub max_app_version: Option<String>,
}

/// Author display metadata.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogAuthorDto {
    /// Author display name.
    pub name: String,
    /// Optional author URL.
    pub url: Option<String>,
}

/// License metadata.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogLicenseDto {
    /// SPDX identifier or individual license id.
    pub id: String,
    /// Optional license display name.
    pub name: Option<String>,
    /// Optional license text URL.
    pub url: Option<String>,
}

/// One distribution file of a published entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFileDto {
    /// File name (safe path segment).
    pub name: String,
    /// Size in bytes.
    pub size: u64,
    /// Expected SHA-256 hex digest (64 lowercase hex chars).
    pub sha256: String,
}

/// Catalog search result — one page of the published catalog
/// (`search-response.schema.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchResult {
    /// Entries on this page.
    pub items: Vec<CatalogEntryDto>,
    /// Total number of published entries across all pages.
    pub total: u64,
    /// Page size actually applied by the server.
    pub limit: u32,
    /// Offset this page starts at.
    pub offset: u64,
}

/// Distribution descriptor for one published revision
/// (`download-descriptor.schema.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadDescriptorDto {
    /// Asset body URL (immutable per revision; structure is opaque to clients).
    pub url: String,
    /// Expected SHA-256 hex digest (64 lowercase hex chars).
    pub sha256: String,
    /// Expected asset size in bytes; verified after download.
    pub size_bytes: u64,
    /// Canonical file name of the asset.
    pub file_name: String,
    /// Revision the descriptor resolves.
    pub revision: u32,
    /// Optional expiry timestamp (ISO 8601).
    pub expires_at: Option<String>,
}

/// Errors produced by catalog query operations.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CatalogError {
    /// Non-success HTTP status. `code` is the wire `error.code` when the body
    /// carried the v1 error envelope (`invalid_parameter`, `content_not_found`,
    /// `method_not_allowed`, `rate_limited`, `internal_error`,
    /// `service_unavailable`); `None` otherwise.
    Http {
        /// HTTP status code.
        status: u16,
        /// Wire error code from the error envelope, when present.
        code: Option<String>,
        /// User-safe detail (wire message or a fallback).
        detail: String,
    },
    /// Client-side input failed validation before a request was built.
    InvalidInput(String),
    /// Transport failure (DNS, timeout, connection).
    Transport(String),
    /// Response body did not match the expected shape.
    InvalidResponse(String),
}

impl std::fmt::Display for CatalogError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Http {
                status,
                code,
                detail,
            } => match code {
                Some(code) => {
                    write!(
                        f,
                        "catalog request failed (HTTP {status}, code={code}): {detail}"
                    )
                }
                None => write!(f, "catalog request failed (HTTP {status}): {detail}"),
            },
            Self::InvalidInput(detail) => write!(f, "catalog request invalid: {detail}"),
            Self::Transport(detail) => write!(f, "catalog network error: {detail}"),
            Self::InvalidResponse(detail) => {
                write!(f, "catalog response invalid: {detail}")
            }
        }
    }
}

impl std::error::Error for CatalogError {}

/// A raw HTTP response from the transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogResponse {
    /// HTTP status code.
    pub status: u16,
    /// Response body.
    pub body: String,
}

/// Catalog HTTP transport abstraction.
///
/// The real implementation uses `reqwest`. Tests inject a fake transport so
/// status codes, pagination, and error mapping are deterministic.
pub trait CatalogTransport {
    /// Performs a GET against `url` with the given headers.
    ///
    /// # Errors
    ///
    /// Returns `CatalogError::Transport` when the request cannot complete.
    fn get(&self, url: &str, headers: &[(String, String)])
        -> Result<CatalogResponse, CatalogError>;
}

/// Default `reqwest`-backed catalog transport.
#[derive(Debug)]
pub struct ReqwestCatalogTransport {
    client: reqwest::blocking::Client,
}

impl ReqwestCatalogTransport {
    /// Creates a transport with the given request timeout.
    #[must_use]
    pub fn with_timeout(timeout: Duration) -> Self {
        let client = reqwest::blocking::Client::builder()
            .timeout(timeout)
            .build()
            .expect("failed to build HTTP client");
        Self { client }
    }
}

impl Default for ReqwestCatalogTransport {
    fn default() -> Self {
        Self::with_timeout(DEFAULT_CATALOG_TIMEOUT)
    }
}

impl CatalogTransport for ReqwestCatalogTransport {
    fn get(
        &self,
        url: &str,
        headers: &[(String, String)],
    ) -> Result<CatalogResponse, CatalogError> {
        let mut request = self.client.get(url);
        for (name, value) in headers {
            request = request.header(name, value);
        }
        let response = request.send().map_err(|e| {
            if e.is_timeout() {
                CatalogError::Transport("connection timed out".to_string())
            } else if e.is_connect() {
                CatalogError::Transport("network unavailable".to_string())
            } else {
                CatalogError::Transport(e.to_string())
            }
        })?;
        let status = response.status().as_u16();
        let body = response
            .text()
            .map_err(|e| CatalogError::Transport(e.to_string()))?;
        Ok(CatalogResponse { status, body })
    }
}

/// Default timeout for catalog requests.
pub const DEFAULT_CATALOG_TIMEOUT: Duration = Duration::from_secs(15);

/// Request headers shared by every catalog call. The public v1 contract is
/// secret-free: no API key or bearer token is ever attached.
fn base_headers() -> Vec<(String, String)> {
    vec![("Accept".to_string(), "application/json".to_string())]
}

/// Catalog query client for the v1 public contract.
pub struct CatalogClient<T = ReqwestCatalogTransport> {
    /// Catalog service configuration.
    config: CatalogConfig,
    /// HTTP transport.
    transport: T,
}

impl CatalogClient<ReqwestCatalogTransport> {
    /// Creates a catalog client with the default transport.
    #[must_use]
    pub fn new(config: CatalogConfig) -> Self {
        Self::with_transport(config, ReqwestCatalogTransport::default())
    }
}

impl<T> CatalogClient<T>
where
    T: CatalogTransport,
{
    /// Creates a catalog client with an explicit transport.
    #[must_use]
    pub fn with_transport(config: CatalogConfig, transport: T) -> Self {
        Self { config, transport }
    }

    /// Searches the published catalog (`GET /catalog/v1/contents`).
    ///
    /// # Errors
    ///
    /// Returns `CatalogError` on transport failure, non-success HTTP status
    /// (with the wire error code mapped), or an invalid response shape.
    pub fn search(&self, query: &CatalogQuery) -> Result<CatalogSearchResult, CatalogError> {
        let url = format!(
            "{}{}",
            self.config.contents_url(),
            build_query_string(query)
        );
        let response = self.transport.get(&url, &base_headers())?;

        if !(200..300).contains(&response.status) {
            return Err(error_from_response(&response));
        }

        parse_search_result(&response.body)
    }

    /// Fetches a single published entry (`GET /catalog/v1/contents/{id}`).
    ///
    /// Unknown, draft, and revoked content are indistinguishable: the service
    /// answers `404 content_not_found` for all of them.
    ///
    /// # Errors
    ///
    /// Returns `CatalogError` on transport failure, non-success HTTP status,
    /// or an invalid response shape.
    pub fn detail(&self, content_id: &str) -> Result<CatalogEntryDto, CatalogError> {
        validate_content_id(content_id)?;
        let url = self.config.content_url(content_id);
        let response = self.transport.get(&url, &base_headers())?;

        if !(200..300).contains(&response.status) {
            return Err(error_from_response(&response));
        }

        parse_entry(&response.body)
    }

    /// Resolves the distribution descriptor of one published revision
    /// (`GET /catalog/v1/contents/{id}/download`).
    ///
    /// Download and execution remain separate operations: the descriptor only
    /// names the asset and its integrity contract; the caller performs the
    /// streamed download and verification.
    ///
    /// # Errors
    ///
    /// Returns `CatalogError` on transport failure, non-success HTTP status,
    /// or an invalid response shape.
    pub fn download_descriptor(
        &self,
        content_id: &str,
    ) -> Result<DownloadDescriptorDto, CatalogError> {
        validate_content_id(content_id)?;
        let url = self.config.download_url(content_id);
        let response = self.transport.get(&url, &base_headers())?;

        if !(200..300).contains(&response.status) {
            return Err(error_from_response(&response));
        }

        parse_download_descriptor(&response.body)
    }
}

fn validate_content_id(content_id: &str) -> Result<(), CatalogError> {
    if is_content_id_shape(content_id) {
        Ok(())
    } else {
        Err(CatalogError::InvalidInput(format!(
            "invalid content id: {content_id}"
        )))
    }
}

/// Wire error envelope (`error.schema.json`).
#[derive(Debug, Deserialize)]
struct CatalogErrorEnvelopeDto {
    error: CatalogErrorBodyDto,
}

#[derive(Debug, Deserialize)]
struct CatalogErrorBodyDto {
    code: Option<String>,
    message: Option<String>,
}

/// Maps a non-success response to `CatalogError::Http`, preserving the HTTP
/// status and the wire `error.code` when the body carries the v1 envelope.
fn error_from_response(response: &CatalogResponse) -> CatalogError {
    let envelope = serde_json::from_str::<CatalogErrorEnvelopeDto>(&response.body).ok();
    let code = envelope
        .as_ref()
        .and_then(|e| e.error.code.clone())
        .filter(|code| !code.is_empty());
    let detail = envelope
        .and_then(|e| e.error.message)
        .unwrap_or_else(|| format!("HTTP {}", response.status));
    CatalogError::Http {
        status: response.status,
        code,
        detail,
    }
}

fn parse_search_result(body: &str) -> Result<CatalogSearchResult, CatalogError> {
    let value: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| CatalogError::InvalidResponse(format!("JSON parse error: {e}")))?;
    if !value.is_object() {
        return Err(CatalogError::InvalidResponse(
            "search response must be an object".to_string(),
        ));
    }
    let items = value
        .get("items")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| {
            CatalogError::InvalidResponse("response must be { items: array }".to_string())
        })?;
    let total = required_u64(&value, "total")?;
    let limit = required_u64(&value, "limit")?;
    let offset = required_u64(&value, "offset")?;
    if limit == 0 || limit > 100 {
        return Err(CatalogError::InvalidResponse(format!(
            "paging limit out of range: {limit}"
        )));
    }

    let rows = items
        .iter()
        .map(parse_entry_value)
        .collect::<Result<Vec<_>, _>>()?;
    Ok(CatalogSearchResult {
        items: rows,
        total,
        limit: u32::try_from(limit)
            .map_err(|_| CatalogError::InvalidResponse("paging limit overflow".to_string()))?,
        offset,
    })
}

fn required_u64(value: &serde_json::Value, key: &str) -> Result<u64, CatalogError> {
    value
        .get(key)
        .and_then(serde_json::Value::as_u64)
        .ok_or_else(|| {
            CatalogError::InvalidResponse(format!("response must include integer {key}"))
        })
}

fn parse_entry(body: &str) -> Result<CatalogEntryDto, CatalogError> {
    let value: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| CatalogError::InvalidResponse(format!("JSON parse error: {e}")))?;
    parse_entry_value(&value)
}

fn parse_entry_value(value: &serde_json::Value) -> Result<CatalogEntryDto, CatalogError> {
    validate_creator_id_field(value)?;
    let dto: CatalogEntryDto = serde_json::from_value(value.clone())
        .map_err(|e| CatalogError::InvalidResponse(format!("catalog entry invalid: {e}")))?;
    validate_entry(&dto)?;
    Ok(dto)
}

/// Validates the `creatorId` field on the raw wire value. The v1 contract
/// marks the field optional-but-non-null: absent means an official
/// Git-managed entry, a string carries the publisher slug. Serde's
/// `Option<String>` cannot tell absent from explicit `null`, so the
/// presence check must run on the JSON value itself — a present-but-null
/// or non-string `creatorId` is a contract violation, not an official
/// entry.
fn validate_creator_id_field(value: &serde_json::Value) -> Result<(), CatalogError> {
    let Some(field) = value.get("creatorId") else {
        return Ok(());
    };
    let Some(slug) = field.as_str() else {
        return Err(CatalogError::InvalidResponse(
            "entry creatorId must be a non-null string".to_string(),
        ));
    };
    if !is_content_id_shape(slug) {
        return Err(CatalogError::InvalidResponse(format!(
            "entry creatorId invalid: {slug}"
        )));
    }
    Ok(())
}

/// Applies the schema-level value constraints that serde cannot express
/// (patterns, minimums). Unknown fields are tolerated: the v1 contract lets
/// clients ignore fields added inside v1.
fn validate_entry(entry: &CatalogEntryDto) -> Result<(), CatalogError> {
    if !is_content_id_shape(&entry.content_id) {
        return Err(CatalogError::InvalidResponse(format!(
            "entry content id invalid: {}",
            entry.content_id
        )));
    }
    if entry.revision == 0 {
        return Err(CatalogError::InvalidResponse(
            "entry revision must be >= 1".to_string(),
        ));
    }
    if entry.title.trim().is_empty() || entry.title.len() > 200 {
        return Err(CatalogError::InvalidResponse(
            "entry title length out of range".to_string(),
        ));
    }
    if entry.platforms.is_empty() {
        return Err(CatalogError::InvalidResponse(
            "entry must include at least one platform".to_string(),
        ));
    }
    if entry.files.is_empty() || entry.files.len() > 10 {
        return Err(CatalogError::InvalidResponse(
            "entry must include 1..=10 files".to_string(),
        ));
    }
    for file in &entry.files {
        if file.name.is_empty()
            || file.name.len() > 255
            || !file
                .name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            return Err(CatalogError::InvalidResponse(format!(
                "file name invalid: {}",
                file.name
            )));
        }
        if file.size == 0 {
            return Err(CatalogError::InvalidResponse(format!(
                "file size must be >= 1: {}",
                file.name
            )));
        }
        if !is_hex64(&file.sha256) {
            return Err(CatalogError::InvalidResponse(format!(
                "file sha256 must be 64 hex characters: {}",
                file.name
            )));
        }
    }
    if entry.author.name.trim().is_empty() {
        return Err(CatalogError::InvalidResponse(
            "entry author name is required".to_string(),
        ));
    }
    if entry.license.id.trim().is_empty() {
        return Err(CatalogError::InvalidResponse(
            "entry license id is required".to_string(),
        ));
    }
    // Provenance/archive consistency (ADR-0009): a community entry always
    // distributes exactly one package archive under the deterministic
    // projection name `{contentId}-r{revision}.zip`; official entries
    // carry loose files and omit `creatorId`.
    if entry.creator_id.is_some() {
        let expected = format!("{}-r{}.zip", entry.content_id, entry.revision);
        if entry.files.len() != 1 || entry.files[0].name != expected {
            return Err(CatalogError::InvalidResponse(format!(
                "community entry must distribute the package archive {expected}"
            )));
        }
    }
    Ok(())
}

fn parse_download_descriptor(body: &str) -> Result<DownloadDescriptorDto, CatalogError> {
    let dto: DownloadDescriptorDto = serde_json::from_str(body)
        .map_err(|e| CatalogError::InvalidResponse(format!("JSON parse error: {e}")))?;
    if !is_hex64(&dto.sha256) {
        return Err(CatalogError::InvalidResponse(
            "descriptor sha256 must be 64 hex characters".to_string(),
        ));
    }
    if dto.size_bytes == 0 {
        return Err(CatalogError::InvalidResponse(
            "descriptor sizeBytes must be >= 1".to_string(),
        ));
    }
    if dto.revision == 0 {
        return Err(CatalogError::InvalidResponse(
            "descriptor revision must be >= 1".to_string(),
        ));
    }
    if !dto.url.starts_with("https://") {
        return Err(CatalogError::InvalidResponse(
            "descriptor url must be https".to_string(),
        ));
    }
    if dto.file_name.is_empty() {
        return Err(CatalogError::InvalidResponse(
            "descriptor fileName is required".to_string(),
        ));
    }
    Ok(dto)
}

/// Returns true for the `contentId` slug shape (`[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?`).
fn is_content_id_shape(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > 64 {
        return false;
    }
    let alnum = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    if !alnum(bytes[0]) || !alnum(bytes[bytes.len() - 1]) {
        return false;
    }
    if bytes.len() >= 2 {
        return bytes[1..bytes.len() - 1]
            .iter()
            .all(|b| alnum(*b) || *b == b'-');
    }
    true
}

/// Returns true for a 64-character lowercase hex string.
fn is_hex64(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn build_query_string(query: &CatalogQuery) -> String {
    let mut parts: Vec<(String, String)> = Vec::new();
    if let Some(q) = &query.q {
        if !q.is_empty() {
            parts.push(("q".to_string(), q.clone()));
        }
    }
    if let Some(category) = &query.category {
        if !category.is_empty() {
            parts.push(("category".to_string(), category.clone()));
        }
    }
    if let Some(tag) = &query.tag {
        if !tag.is_empty() {
            parts.push(("tag".to_string(), tag.clone()));
        }
    }
    if let Some(platform) = &query.platform {
        if !platform.is_empty() {
            parts.push(("platform".to_string(), platform.clone()));
        }
    }
    if let Some(limit) = query.limit {
        parts.push(("limit".to_string(), limit.to_string()));
    }
    if let Some(offset) = query.offset {
        parts.push(("offset".to_string(), offset.to_string()));
    }
    if parts.is_empty() {
        return String::new();
    }
    format!(
        "?{}",
        parts
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("&")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, Default)]
    struct FakeTransport {
        responses: Vec<CatalogResponse>,
        requested: std::cell::RefCell<Vec<RecordedRequest>>,
    }

    type RecordedRequest = (String, Vec<(String, String)>);

    impl FakeTransport {
        fn with(response: CatalogResponse) -> Self {
            Self {
                responses: vec![response],
                requested: std::cell::RefCell::new(Vec::new()),
            }
        }

        fn empty() -> Self {
            Self {
                responses: Vec::new(),
                requested: std::cell::RefCell::new(Vec::new()),
            }
        }
    }

    impl CatalogTransport for FakeTransport {
        fn get(
            &self,
            url: &str,
            headers: &[(String, String)],
        ) -> Result<CatalogResponse, CatalogError> {
            self.requested
                .borrow_mut()
                .push((url.to_string(), headers.to_vec()));
            self.responses
                .first()
                .cloned()
                .ok_or_else(|| CatalogError::Transport("no mock response".to_string()))
        }
    }

    fn test_config() -> CatalogConfig {
        CatalogConfig::new("https://catalog.example.com".to_string()).unwrap()
    }

    /// Reads a contract fixture from the machine-readable contract directory
    /// (shared with the TS mapper tests).
    fn fixture(name: &str) -> String {
        std::fs::read_to_string(format!(
            "{}/../../../docs/architecture/catalog/fixtures/v1/{name}.json",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap_or_else(|e| panic!("fixture {name} must be readable: {e}"))
    }

    fn ok(body: String) -> CatalogResponse {
        CatalogResponse { status: 200, body }
    }

    fn sample_entry_json(content_id: &str) -> serde_json::Value {
        serde_json::json!({
            "contentId": content_id,
            "revision": 1,
            "type": "preset",
            "title": "Sample",
            "platforms": ["after-effects"],
            "author": { "name": "ty-plus" },
            "license": { "id": "MIT" },
            "files": [
                {
                    "name": "sample.zip",
                    "size": 1,
                    "sha256": "0".repeat(64),
                }
            ],
            "publishedAt": "2026-12-01T00:00:00Z",
        })
    }

    // ===== Contract fixture acceptance =====

    #[test]
    fn search_accepts_published_fixture() {
        let transport = FakeTransport::with(ok(fixture("search-response.published")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let result = client.search(&CatalogQuery::default()).unwrap();
        assert_eq!(result.items.len(), 2);
        assert_eq!(result.total, 2);
        assert_eq!(result.limit, 50);
        assert_eq!(result.offset, 0);

        let first = &result.items[0];
        assert_eq!(first.content_id, "vintage-film-look");
        assert_eq!(first.revision, 2);
        assert_eq!(first.kind, "preset");
        assert_eq!(first.title, "Vintage Film Look");
        assert_eq!(first.platforms, vec!["after-effects".to_string()]);
        assert_eq!(first.files.len(), 1);
        assert_eq!(first.files[0].size, 1048576);
        assert_eq!(
            first.files[0].sha256,
            "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea"
        );
        assert_eq!(first.author.name, "ty-plus");
        assert_eq!(first.license.id, "MIT");
        assert_eq!(first.published_at, "2026-12-01T00:00:00Z");
    }

    #[test]
    fn detail_accepts_preset_fixture() {
        let transport = FakeTransport::with(ok(fixture("detail.preset")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let entry = client.detail("vintage-film-look").unwrap();
        assert_eq!(entry.content_id, "vintage-film-look");
        assert_eq!(entry.category.as_deref(), Some("color"));
        assert_eq!(
            entry.tags,
            Some(vec!["film".to_string(), "color".to_string()])
        );
        // Official Git-managed entries omit the publisher identity.
        assert_eq!(entry.creator_id, None);
    }

    #[test]
    fn detail_accepts_community_fixture_with_creator_id() {
        let transport = FakeTransport::with(ok(fixture("detail.community")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let entry = client.detail("grain-overlay").unwrap();
        assert_eq!(entry.creator_id.as_deref(), Some("grain-studio"));
        // The provenance marker must survive serialization so the IPC
        // boundary can route community packages to `online.package.*`.
        let wire = serde_json::to_value(&entry).unwrap();
        assert_eq!(wire["creatorId"], "grain-studio");
        // Official entries serialize without the key at all.
        let official = serde_json::to_value(CatalogEntryDto {
            creator_id: None,
            ..entry.clone()
        })
        .unwrap();
        assert!(official.get("creatorId").is_none());
    }

    /// Community-entry wire counterexamples: `creatorId` is optional but
    /// non-null, must be a valid publisher slug when present, and a
    /// community entry must distribute the deterministic package archive.
    fn community_entry_with_creator(creator: serde_json::Value) -> serde_json::Value {
        let mut entry = sample_entry_json("grain-overlay");
        entry["type"] = serde_json::json!("plugin");
        entry["creatorId"] = creator;
        entry["files"] = serde_json::json!([
            {
                "name": "grain-overlay-r1.zip",
                "size": 1,
                "sha256": "0".repeat(64),
            }
        ]);
        entry
    }

    fn detail_rejects(entry: serde_json::Value) -> CatalogError {
        let transport = FakeTransport::with(ok(entry.to_string()));
        let client = CatalogClient::with_transport(test_config(), transport);
        client.detail("grain-overlay").unwrap_err()
    }

    #[test]
    fn detail_rejects_null_creator_id() {
        // `creatorId: null` is present-invalid, not an official entry.
        let err = detail_rejects(community_entry_with_creator(serde_json::Value::Null));
        assert!(matches!(err, CatalogError::InvalidResponse(_)), "{err:?}");
    }

    #[test]
    fn detail_rejects_non_string_creator_id() {
        let err = detail_rejects(community_entry_with_creator(serde_json::json!(42)));
        assert!(matches!(err, CatalogError::InvalidResponse(_)), "{err:?}");
    }

    #[test]
    fn detail_rejects_empty_creator_id() {
        let err = detail_rejects(community_entry_with_creator(serde_json::json!("")));
        assert!(matches!(err, CatalogError::InvalidResponse(_)), "{err:?}");
    }

    #[test]
    fn detail_rejects_non_slug_creator_id() {
        for slug in ["Grain-Studio", "grain studio", "-grain", "grain-"] {
            let err = detail_rejects(community_entry_with_creator(serde_json::json!(slug)));
            assert!(
                matches!(err, CatalogError::InvalidResponse(_)),
                "slug {slug:?} must be rejected: {err:?}"
            );
        }
    }

    #[test]
    fn detail_rejects_community_entry_without_package_archive() {
        // A community entry distributing loose files (or a wrongly named
        // archive) violates the ADR-0009 projection contract.
        for files in [
            serde_json::json!([{ "name": "overlay.jsx", "size": 1, "sha256": "0".repeat(64) }]),
            serde_json::json!([
                { "name": "grain-overlay.zip", "size": 1, "sha256": "0".repeat(64) },
                { "name": "grain-overlay-r1.zip", "size": 1, "sha256": "0".repeat(64) }
            ]),
            serde_json::json!([{ "name": "grain-overlay-r2.zip", "size": 1, "sha256": "0".repeat(64) }]),
        ] {
            let mut entry = community_entry_with_creator(serde_json::json!("grain-studio"));
            entry["files"] = files;
            let err = detail_rejects(entry);
            assert!(matches!(err, CatalogError::InvalidResponse(_)), "{err:?}");
        }
    }

    #[test]
    fn detail_accepts_community_entry_with_package_archive() {
        let transport = FakeTransport::with(ok(community_entry_with_creator(serde_json::json!(
            "grain-studio"
        ))
        .to_string()));
        let client = CatalogClient::with_transport(test_config(), transport);
        let entry = client.detail("grain-overlay").unwrap();
        assert_eq!(entry.creator_id.as_deref(), Some("grain-studio"));
    }

    #[test]
    fn detail_accepts_official_entry_with_loose_zip() {
        // Official entries may carry loose `.zip` preset files, but never
        // the deterministic community archive name — that shape implies
        // publisher provenance the entry does not declare.
        // (The contract does not reject this at the wire: provenance is
        // declared, not inferred. This test pins that official loose
        // files — including `.zip` — keep parsing.)
        let mut entry = sample_entry_json("vintage-film-look");
        entry["files"] = serde_json::json!([
            { "name": "vintage-film-look.zip", "size": 1, "sha256": "0".repeat(64) }
        ]);
        let transport = FakeTransport::with(ok(entry.to_string()));
        let client = CatalogClient::with_transport(test_config(), transport);
        let parsed = client.detail("vintage-film-look").unwrap();
        assert_eq!(parsed.creator_id, None);
    }

    #[test]
    fn download_accepts_descriptor_fixture() {
        let transport = FakeTransport::with(ok(fixture("download-descriptor.preset")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let descriptor = client.download_descriptor("vintage-film-look").unwrap();
        assert_eq!(descriptor.file_name, "vintage-film-look.zip");
        assert_eq!(descriptor.size_bytes, 1048576);
        assert_eq!(descriptor.revision, 2);
        assert!(descriptor.url.starts_with("https://"));
    }

    #[test]
    fn http_error_maps_wire_error_envelope() {
        let transport = FakeTransport::with(CatalogResponse {
            status: 404,
            body: fixture("error.contentNotFound"),
        });
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.detail("gone-content").unwrap_err();
        match error {
            CatalogError::Http { status, code, .. } => {
                assert_eq!(status, 404);
                assert_eq!(code.as_deref(), Some("content_not_found"));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn missing_paging_fields_reject_invalid_response_fixture() {
        let transport = FakeTransport::with(ok(fixture("invalidResponse.missingTotal")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.search(&CatalogQuery::default()).unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn bad_sha256_rejects_invalid_entry_fixture() {
        let transport = FakeTransport::with(ok(fixture("invalidEntry.badSha256")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.search(&CatalogQuery::default()).unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn unknown_fields_are_tolerated_per_v1_forward_compatibility() {
        // `invalidEntry.unknownField.json` fails JSON Schema validation
        // (schema governs the server side), but clients may ignore v1-internal
        // additions, so the client mapper accepts the entry.
        let entry = fixture("invalidEntry.unknownField");
        let body = format!("{{\"items\": [{entry}], \"total\": 1, \"limit\": 50, \"offset\": 0}}");
        let transport = FakeTransport::with(ok(body));
        let client = CatalogClient::with_transport(test_config(), transport);

        let result = client.search(&CatalogQuery::default()).unwrap();
        assert_eq!(result.items[0].content_id, "unknown-field-entry");
    }

    // ===== Endpoint construction =====

    #[test]
    fn search_builds_correct_endpoint_and_headers() {
        let transport = FakeTransport::with(ok(serde_json::json!({
            "items": [sample_entry_json("p1")],
            "total": 1,
            "limit": 50,
            "offset": 0,
        })
        .to_string()));
        let client = CatalogClient::with_transport(test_config(), transport);

        let result = client
            .search(&CatalogQuery {
                q: Some("cam".to_string()),
                limit: Some(10),
                ..Default::default()
            })
            .unwrap();

        assert_eq!(result.items.len(), 1);
        assert_eq!(result.items[0].content_id, "p1");

        let (url, headers) = &client.transport.requested.borrow()[0];
        assert_eq!(
            url,
            "https://catalog.example.com/catalog/v1/contents?q=cam&limit=10"
        );
        let header_map: std::collections::HashMap<&str, &str> = headers
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        assert_eq!(header_map.get("Accept"), Some(&"application/json"));
        // The v1 contract is secret-free: no credentials are ever attached.
        assert!(!header_map.contains_key("apikey"));
        assert!(!header_map.contains_key("Authorization"));
    }

    #[test]
    fn pagination_params_are_encoded() {
        let transport = FakeTransport::with(ok(
            serde_json::json!({ "items": [], "total": 0, "limit": 5, "offset": 20 }).to_string(),
        ));
        let client = CatalogClient::with_transport(test_config(), transport);

        let _ = client
            .search(&CatalogQuery {
                offset: Some(20),
                limit: Some(5),
                ..Default::default()
            })
            .unwrap();

        let (url, _) = &client.transport.requested.borrow()[0];
        assert!(url.ends_with("?limit=5&offset=20"), "unexpected URL: {url}");
    }

    #[test]
    fn detail_builds_v1_content_endpoint() {
        let transport = FakeTransport::with(ok(fixture("detail.preset")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let _ = client.detail("vintage-film-look").unwrap();
        let (url, _) = &client.transport.requested.borrow()[0];
        assert_eq!(
            url,
            "https://catalog.example.com/catalog/v1/contents/vintage-film-look"
        );
    }

    #[test]
    fn download_builds_v1_descriptor_endpoint() {
        let transport = FakeTransport::with(ok(fixture("download-descriptor.preset")));
        let client = CatalogClient::with_transport(test_config(), transport);

        let _ = client.download_descriptor("vintage-film-look").unwrap();
        let (url, _) = &client.transport.requested.borrow()[0];
        assert_eq!(
            url,
            "https://catalog.example.com/catalog/v1/contents/vintage-film-look/download"
        );
    }

    #[test]
    fn invalid_content_ids_are_rejected_before_transport() {
        let transport = FakeTransport::empty();
        let client = CatalogClient::with_transport(test_config(), transport);

        for bad in ["", "../escape", "UPPER", "-lead", "trail-", "with space"] {
            let error = client.detail(bad).unwrap_err();
            assert!(matches!(error, CatalogError::InvalidInput(_)), "id: {bad}");
            assert!(
                client.transport.requested.borrow().is_empty(),
                "no request may leave for id: {bad}"
            );
        }
    }

    // ===== Error handling =====

    #[test]
    fn http_error_without_envelope_keeps_status_only() {
        let transport = FakeTransport::with(CatalogResponse {
            status: 500,
            body: "boom".to_string(),
        });
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.search(&CatalogQuery::default()).unwrap_err();
        match error {
            CatalogError::Http { status, code, .. } => {
                assert_eq!(status, 500);
                assert_eq!(code, None);
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn transport_failure_maps_to_transport_error() {
        let transport = FakeTransport::empty();
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.search(&CatalogQuery::default()).unwrap_err();
        assert!(matches!(error, CatalogError::Transport(_)));
    }

    #[test]
    fn malformed_json_is_rejected() {
        let transport = FakeTransport::with(ok("not json".to_string()));
        let client = CatalogClient::with_transport(test_config(), transport);

        let error = client.search(&CatalogQuery::default()).unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn empty_items_are_allowed() {
        let transport = FakeTransport::with(ok(
            serde_json::json!({ "items": [], "total": 0, "limit": 50, "offset": 0 }).to_string(),
        ));
        let client = CatalogClient::with_transport(test_config(), transport);

        let result = client.search(&CatalogQuery::default()).unwrap();
        assert!(result.items.is_empty());
        assert_eq!(result.total, 0);
    }

    #[test]
    fn catalog_error_display() {
        assert_eq!(
            CatalogError::Http {
                status: 500,
                code: Some("internal_error".to_string()),
                detail: "boom".to_string(),
            }
            .to_string(),
            "catalog request failed (HTTP 500, code=internal_error): boom"
        );
        assert_eq!(
            CatalogError::Http {
                status: 503,
                code: None,
                detail: "HTTP 503".to_string(),
            }
            .to_string(),
            "catalog request failed (HTTP 503): HTTP 503"
        );
        assert_eq!(
            CatalogError::Transport("timeout".to_string()).to_string(),
            "catalog network error: timeout"
        );
        assert_eq!(
            CatalogError::InvalidInput("../escape".to_string()).to_string(),
            "catalog request invalid: ../escape"
        );
    }

    // ===== Descriptor validation =====

    #[test]
    fn download_descriptor_requires_https_url_and_hex_sha256() {
        let error = parse_download_descriptor(
            &serde_json::json!({
                "url": "http://insecure.example.com/p.zip",
                "sha256": "0".repeat(64),
                "sizeBytes": 1,
                "fileName": "p.zip",
                "revision": 1,
            })
            .to_string(),
        )
        .unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));

        let error = parse_download_descriptor(
            &serde_json::json!({
                "url": "https://cdn.example.com/p.zip",
                "sha256": "nothex",
                "sizeBytes": 1,
                "fileName": "p.zip",
                "revision": 1,
            })
            .to_string(),
        )
        .unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn download_descriptor_requires_size_and_revision() {
        let error = parse_download_descriptor(
            &serde_json::json!({
                "url": "https://cdn.example.com/p.zip",
                "sha256": "0".repeat(64),
                "sizeBytes": 0,
                "fileName": "p.zip",
                "revision": 1,
            })
            .to_string(),
        )
        .unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));

        let error = parse_download_descriptor(
            &serde_json::json!({
                "url": "https://cdn.example.com/p.zip",
                "sha256": "0".repeat(64),
                "sizeBytes": 1,
                "fileName": "p.zip",
                "revision": 0,
            })
            .to_string(),
        )
        .unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn download_descriptor_rejects_non_object_response() {
        let error = parse_download_descriptor("[1, 2]").unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn entry_validation_rejects_empty_platforms_and_files() {
        let mut entry = sample_entry_json("bad-entry");
        entry["platforms"] = serde_json::json!([]);
        let error = parse_entry_value(&entry).unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));

        let mut entry = sample_entry_json("bad-entry");
        entry["files"] = serde_json::json!([]);
        let error = parse_entry_value(&entry).unwrap_err();
        assert!(matches!(error, CatalogError::InvalidResponse(_)));
    }

    #[test]
    fn content_id_shape_helper() {
        assert!(is_content_id_shape("vintage-film-look"));
        assert!(is_content_id_shape("a1"));
        assert!(is_content_id_shape("do--uble"));
        assert!(!is_content_id_shape("-lead"));
        assert!(!is_content_id_shape("trail-"));
        assert!(!is_content_id_shape("UPPER"));
        assert!(!is_content_id_shape(""));
    }
}
