//! Online configuration.
//!
//! The online catalog is a single public service: one base URL, no secrets.
//! The base URL is either supplied explicitly (tests, composition roots) or
//! resolved from `TY_PLUS_CATALOG_BASE_URL`.

use serde::{Deserialize, Serialize};

/// Catalog service configuration.
///
/// ADR-0008: the online catalog needs exactly one secret-free input — the
/// service base URL. All endpoints are derived from it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogConfig {
    /// Catalog service base URL (no trailing slash).
    base_url: String,
}

/// Environment variable holding the catalog service base URL.
pub const CATALOG_BASE_URL_ENV: &str = "TY_PLUS_CATALOG_BASE_URL";

impl CatalogConfig {
    /// Creates a configuration from an explicit base URL.
    ///
    /// # Errors
    ///
    /// Returns `ConfigError::MissingBaseUrl` when the URL is empty.
    pub fn new(base_url: String) -> Result<Self, ConfigError> {
        let base_url = base_url.trim_end_matches('/').to_string();
        if base_url.is_empty() {
            return Err(ConfigError::MissingBaseUrl);
        }
        Ok(Self { base_url })
    }

    /// Returns the configured catalog base URL.
    #[must_use]
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    /// Version-less liveness probe path (`GET /health`).
    #[must_use]
    pub fn health_url(&self) -> String {
        format!("{}/health", self.base_url)
    }

    /// `GET /catalog/v1/contents` search endpoint.
    #[must_use]
    pub fn contents_url(&self) -> String {
        format!("{}/catalog/v1/contents", self.base_url)
    }

    /// `GET /catalog/v1/contents/{contentId}` detail endpoint.
    #[must_use]
    pub fn content_url(&self, content_id: &str) -> String {
        format!("{}/catalog/v1/contents/{}", self.base_url, content_id)
    }

    /// `GET /catalog/v1/contents/{contentId}/download` descriptor endpoint.
    #[must_use]
    pub fn download_url(&self, content_id: &str) -> String {
        format!(
            "{}/catalog/v1/contents/{}/download",
            self.base_url, content_id
        )
    }
}

/// Configuration errors.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConfigError {
    /// The catalog base URL is missing or empty.
    MissingBaseUrl,
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MissingBaseUrl => write!(f, "catalog base URL is required"),
        }
    }
}

impl std::error::Error for ConfigError {}

/// Resolves configuration from the `TY_PLUS_CATALOG_BASE_URL` environment
/// variable.
///
/// # Errors
///
/// Returns `ConfigError` when the variable is missing or empty.
pub fn resolve_from_env() -> Result<CatalogConfig, ConfigError> {
    let base_url = std::env::var(CATALOG_BASE_URL_ENV).unwrap_or_default();
    CatalogConfig::new(base_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_requires_base_url() {
        assert_eq!(
            CatalogConfig::new(String::new()),
            Err(ConfigError::MissingBaseUrl)
        );
    }

    #[test]
    fn config_strips_trailing_slashes() {
        let config = CatalogConfig::new("https://catalog.example.com///".to_string()).unwrap();
        assert_eq!(config.base_url(), "https://catalog.example.com");
    }

    #[test]
    fn config_builds_contract_endpoint_urls() {
        let config = CatalogConfig::new("https://catalog.example.com".to_string()).unwrap();
        assert_eq!(
            config.contents_url(),
            "https://catalog.example.com/catalog/v1/contents"
        );
        assert_eq!(
            config.content_url("vintage-film-look"),
            "https://catalog.example.com/catalog/v1/contents/vintage-film-look"
        );
        assert_eq!(
            config.download_url("vintage-film-look"),
            "https://catalog.example.com/catalog/v1/contents/vintage-film-look/download"
        );
        assert_eq!(config.health_url(), "https://catalog.example.com/health");
    }

    #[test]
    fn resolve_from_env_reads_catalog_base_url() {
        std::env::set_var(CATALOG_BASE_URL_ENV, "https://env.example.com");
        let config = resolve_from_env().unwrap();
        assert_eq!(config.base_url(), "https://env.example.com");
        std::env::remove_var(CATALOG_BASE_URL_ENV);
        assert!(resolve_from_env().is_err());
    }
}
