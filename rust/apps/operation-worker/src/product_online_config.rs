//! Compile-time product online configuration for the worker executable.
//!
//! The online catalog (ADR-0008) is a single secret-free public service: the
//! only build-time input is the catalog service base URL
//! (`TY_PLUS_CATALOG_BASE_URL`). Absent input disables remote operations
//! (`Unconfigured`); malformed input fails closed (`Invalid`).

use ty_plus_online::config::CatalogConfig;
use url::Url;

/// The product configuration state embedded in one worker binary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProductOnlineConfig {
    /// Development binaries may omit the remote configuration.
    Unconfigured,
    /// A complete, typed remote configuration.
    Configured(CatalogConfig),
    /// Malformed compile-time input. Remote operations fail closed.
    Invalid,
}

/// Builds product configuration from compile-time inputs only.
#[must_use]
pub fn build_product_online_config() -> ProductOnlineConfig {
    product_online_config_from_inputs(option_env!("TY_PLUS_CATALOG_BASE_URL"))
}

/// Converts an explicit compile-time input value into the typed online config.
///
/// This helper is public so tests can exercise the same validation used by the
/// `option_env!` factory without mutating process-global environment state.
#[must_use]
pub fn product_online_config_from_inputs(base_url: Option<&str>) -> ProductOnlineConfig {
    let Some(base_url) = base_url else {
        return ProductOnlineConfig::Unconfigured;
    };

    if parse_product_url(base_url).is_none() {
        return ProductOnlineConfig::Invalid;
    }

    match CatalogConfig::new(base_url.to_owned()) {
        Ok(config) => ProductOnlineConfig::Configured(config),
        Err(_) => ProductOnlineConfig::Invalid,
    }
}

/// Parses product endpoints under one explicit policy: HTTP(S), host required,
/// no userinfo, query, or fragment. Paths are allowed for API bases.
fn parse_product_url(value: &str) -> Option<Url> {
    let parsed = Url::parse(value).ok()?;
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return None;
    }
    Some(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compile_time_base_url_builds_typed_config() {
        let config = product_online_config_from_inputs(Some("https://catalog.example.com"));
        let ProductOnlineConfig::Configured(config) = config else {
            panic!("complete compile-time input must configure online boundary");
        };
        assert_eq!(config.base_url(), "https://catalog.example.com");
    }

    #[test]
    fn malformed_base_url_is_invalid() {
        assert_eq!(
            product_online_config_from_inputs(Some("not-a-url")),
            ProductOnlineConfig::Invalid
        );
        for invalid_url in [
            "ftp://catalog.example.com",
            "https://?query",
            "https://catalog.example.com?query",
            "https://catalog.example.com#fragment",
            "https://user:password@catalog.example.com",
            "https://catalog.example.com?query",
        ] {
            assert_eq!(
                product_online_config_from_inputs(Some(invalid_url)),
                ProductOnlineConfig::Invalid,
                "URL policy must reject {invalid_url}"
            );
        }
        assert_eq!(
            product_online_config_from_inputs(Some("https://catalog.example.com/path?query")),
            ProductOnlineConfig::Invalid
        );
    }

    #[test]
    fn missing_input_disables_remote_without_invalid_state() {
        assert_eq!(
            product_online_config_from_inputs(None),
            ProductOnlineConfig::Unconfigured
        );
    }
}
