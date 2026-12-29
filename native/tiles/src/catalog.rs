//! Approval binds a catalog row to one request. Library registration verifies
//! the asset separately. No branch here dispatches an AE command.
mod package;
#[cfg(all(test, feature = "installed"))]
pub(crate) use crate::appearance::catalog::image;
#[doc(hidden)]
pub use crate::worker::Endpoint;
use crate::{
    selected_root,
    worker::{digest, is_digest, Worker},
    Failed, Panel,
};
pub use package::Migration;
use package::{install, Restore, Revision};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use ty_plus_commands::{catalog::Selection, Action, Ticket};
#[doc(hidden)]
pub use ty_plus_protocol::CanonicalMethod as Method;
pub use ty_plus_protocol::OnlineCatalogSearchItem as Item;
use ty_plus_protocol::{OnlineCatalogSearchResult, OnlineDownloadRequest};
use ty_plus_workspace::{checked_file, downloads, presets::with_snapshot, publish_directory};

pub type Register = fn(&Path, &str, &str, &Path, &str) -> io::Result<String>;

/// No transport, consent or registration on this path. Reopen the exact loose
/// file acknowledged by the worker, even if a second row has the same title.
pub fn registered(root: &Path, id: &str, item: &Item) -> Result<crate::library::Entry, Failed> {
    let selected = Selection::from_detail(item, 0).ok_or_else(mismatch)?;
    let (content, file) = selected.detail();
    let key = format!("{content}-r{}", file.revision);
    ty_plus_workspace::library::downloaded(
        &selected_root(root)?,
        id,
        &key,
        Path::new(&selected.destination()),
        &file.sha256.to_ascii_lowercase(),
    )
    .map_err(|_| {
        Failed::Unchanged(
            "Registration changed. Open Saved downloads and review this revision again.".into(),
        )
    })
}

fn mismatch() -> Failed {
    Failed::Unchanged("Catalog details, saved receipt or file changed. Refresh and review.".into())
}

fn storage(e: io::Error) -> Failed {
    Failed::Unchanged(format!("Check the workspace. {e}"))
}

fn slug(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

fn active(cancel: &AtomicBool) -> Result<(), Failed> {
    if cancel.load(Ordering::Acquire) {
        return Err(Failed::Unchanged(
            "Cancelled. Review before retrying.".into(),
        ));
    }
    Ok(())
}

pub struct Offer {
    item: Item,
    approval: Option<(Panel, Ticket)>,
    destination: String,
    local_only: bool,
}

impl Offer {
    pub fn review(item: Item) -> Result<Self, Failed> {
        if !slug(&item.content_id)
            || item.revision == 0
            || item.title.trim().is_empty()
            || !item.platforms.iter().any(|p| p == "after-effects")
        {
            return Err(mismatch());
        }
        if let Some(creator) = &item.creator_id {
            let [archive] = item.files.as_slice() else {
                return Err(mismatch());
            };
            if !slug(creator)
                || !is_digest(&archive.sha256)
                || archive.size == 0
                || archive.name.is_empty()
                || archive.name.contains(['/', '\\'])
            {
                return Err(mismatch());
            }
            let destination = format!("packages/{}/revisions/r{}", item.content_id, item.revision);
            return Ok(Self {
                item,
                approval: None,
                destination,
                local_only: false,
            });
        }
        let selected = Selection::from_detail(&item, 0).ok_or_else(|| {
            Failed::Unchanged("Choose one compatible FFX, JSX, JSXBIN or JS catalog file.".into())
        })?;
        let destination = selected.destination();
        let mut panel = Panel::default();
        panel.set_visible(true);
        let ticket = panel.ask(Action::Download(selected)).ok_or(Failed::Busy)?;
        Ok(Self {
            item,
            approval: Some((panel, ticket)),
            destination,
            local_only: false,
        })
    }

    pub fn review_saved(item: Item) -> Result<Self, Failed> {
        if item.creator_id.is_some() {
            return Err(mismatch());
        }
        let mut offer = Self::review(item)?;
        offer.local_only = true;
        Ok(offer)
    }

    pub fn destination(&self) -> &str {
        &self.destination
    }
    pub fn digest_label(&self) -> String {
        format!("SHA-256 {}", grouped_digest(&self.item.files[0].sha256))
    }
    pub fn item(&self) -> &Item {
        &self.item
    }

    pub fn confirm(self) -> Result<Job, Failed> {
        let action = match self.approval {
            Some((mut panel, ticket)) => {
                let request = panel
                    .answer(&ticket, true)
                    .and_then(|approval| approval.download())
                    .ok_or(Failed::Expired)?;
                Operation::Download(Box::new(self.item), Box::new(request), self.local_only)
            }
            None => Operation::Install(Box::new(self.item)),
        };
        Ok(Job(action))
    }
}

#[derive(Debug, Clone)]
pub struct Package {
    record: Value,
    managed: PathBuf,
    verified: Option<Revision>,
    restore: Option<Restore>,
}

impl Package {
    pub fn id(&self) -> &str {
        self.record["contentId"]
            .as_str()
            .expect("validated content id")
    }
    pub fn title(&self) -> &str {
        self.record["title"].as_str().unwrap_or(self.id())
    }
    pub fn revision(&self) -> u64 {
        self.record["revision"]
            .as_u64()
            .expect("validated revision")
    }
    pub fn removal_details(&self) -> Option<String> {
        self.verified.as_ref()?.removal.as_ref()?;
        self.archive_details()
    }
    pub fn archive_details(&self) -> Option<String> {
        self.verified.as_ref()?.archive.as_ref().map(|review| {
            let files = self.record["files"].as_array().expect("verified inventory");
            let names = files.iter().take(5).filter_map(|entry| entry["path"].as_str()).collect::<Vec<_>>().join("\n");
            let more = if files.len() > 5 { format!("\n{} more",files.len()-5) } else {String::new()};
            let hash = grouped_digest(&review.sha256);
            format!("{} · {} bytes\nSHA-256 {hash}\n{} files in packages/{}/revisions/r{}\n{names}{more}",
                review.name, review.size, files.len(), self.id(), self.revision())
        })
    }
    pub fn confirm_removal(self) -> Job {
        Job(Operation::Remove(Box::new(self)))
    }

    pub fn is_retained(&self) -> bool {
        self.restore.is_some()
    }

    pub fn legacy(&self) -> bool {
        self.verified
            .as_ref()
            .is_some_and(|proof| proof.archive.is_none())
    }

    pub fn restore_details(&self) -> Option<String> {
        self.restore.as_ref().map(|restore| restore.describe(self))
    }

    pub fn confirm_restore(self) -> Job {
        Job(Operation::Restore(Box::new(self)))
    }

    pub fn files(&self) -> Vec<&str> {
        if self
            .verified
            .as_ref()
            .is_none_or(|proof| proof.archive.is_none())
        {
            return Vec::new();
        }
        self.record["files"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|file| file["path"].as_str())
            .filter(|name| {
                let extension = Path::new(name)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .unwrap_or("");
                matches!(
                    extension.to_ascii_lowercase().as_str(),
                    "ffx" | "js" | "jsx" | "jsxbin"
                )
            })
            .collect()
    }

    pub fn register(self, path: String) -> Job {
        Job(Operation::Register(Box::new(self), path))
    }
}

/// A successful worker reply supplies the registration ID. This records the
/// source from that same request, independently of the current list selection.
#[derive(Clone)]
pub enum Registration {
    Download(Box<Item>),
    Package(Box<Package>, String),
}

impl Registration {
    pub fn label(&self) -> String {
        match self {
            Self::Download(item) => {
                format!("{} · r{} · {}", item.title, item.revision, item.content_id)
            }
            Self::Package(package, file) => {
                format!("{} · r{} · {file}", package.title(), package.revision())
            }
        }
    }

    pub fn open(&self, root: &Path, id: &str) -> Result<crate::library::Entry, Failed> {
        match self {
            Self::Download(item) => registered(root, id, item),
            Self::Package(package, file) => {
                package::registered(&selected_root(root)?, id, package, file)
            }
        }
    }
}

pub struct Job(Operation);

enum Operation {
    Search(String, u32),
    Download(Box<Item>, Box<OnlineDownloadRequest>, bool),
    Saved,
    Install(Box<Item>),
    Migrate(Box<Migration>),
    Restore(Box<Package>),
    Register(Box<Package>, String),
    Packages,
    Updates,
    Remove(Box<Package>),
}

#[derive(Debug)]
pub enum Reply {
    Found(OnlineCatalogSearchResult),
    Saved(Vec<Item>, usize),
    Registered(String),
    Installed(String),
    Migration(Box<Migration>),
    Removed { id: String, title: String },
    Packages(Vec<Package>),
    Updates(Vec<String>),
}

impl Job {
    pub fn search(query: &str) -> Self {
        Self::page(query, 0)
    }
    pub fn page(query: &str, offset: u32) -> Self {
        Self(Operation::Search(query.trim().to_owned(), offset))
    }
    pub fn registration(&self) -> Option<Registration> {
        match &self.0 {
            Operation::Register(package, file) => {
                Some(Registration::Package(package.clone(), file.clone()))
            }
            Operation::Download(item, ..) => Some(Registration::Download(item.clone())),
            _ => None,
        }
    }

    pub fn package_progress(&self) -> Option<&'static str> {
        match &self.0 {
            Operation::Migrate(_) => {
                Some("Keeping the current package and verifying the new revision…")
            }
            Operation::Restore(_) => {
                Some("Checking both copies and restoring the selected revision…")
            }
            Operation::Register(..) => Some("Verifying and registering a package copy…"),
            _ => None,
        }
    }

    pub fn cancellable(&self) -> bool {
        !matches!(self.0, Operation::Remove(_))
    }
    pub fn saved() -> Self {
        Self(Operation::Saved)
    }
    pub fn packages() -> Self {
        Self(Operation::Packages)
    }
    pub fn updates() -> Self {
        Self(Operation::Updates)
    }

    pub fn run(
        self,
        root: &Path,
        resources: &Path,
        register: Register,
        cancel: &AtomicBool,
    ) -> Result<Reply, Failed> {
        self.execute(root, &Worker(resources), register, cancel)
    }

    #[doc(hidden)]
    pub fn execute(
        self,
        root: &Path,
        worker: &impl Endpoint,
        register: Register,
        cancel: &AtomicBool,
    ) -> Result<Reply, Failed> {
        active(cancel)?;
        let root = selected_root(root)?;
        if let Operation::Download(item, request, local_only) = self.0 {
            return download(&root, *item, *request, local_only, worker, register, cancel);
        }
        if matches!(self.0, Operation::Saved) {
            return saved(&root, cancel);
        }
        // ExplicitShared appends "ty-plus". Never send a sibling of the user's
        // marked copy as the managed root when that copy has a custom name.
        let parent = if root.ends_with("ty-plus") {
            root.parent().ok_or_else(mismatch)?.to_owned()
        } else {
            let parent = directory(&root, ".ty-plus-online")?;
            directory(&parent, "ty-plus")?;
            parent
        };
        let managed = parent.join("ty-plus");
        let call = |method, payload| worker.call(&parent, method, payload, cancel);
        match self.0 {
            Operation::Search(query, offset) => {
                if query.len() > 512 {
                    return Err(Failed::Unchanged("Use a shorter search.".into()));
                }
                let mut payload = json!({"platform":"after-effects","limit":20,"offset":offset});
                if !query.is_empty() {
                    payload["q"] = query.into();
                }
                let response = call(Method::OnlineCatalogSearch, payload)?;
                let result: OnlineCatalogSearchResult =
                    serde_json::from_value(response).map_err(|_| mismatch())?;
                if result.offset != u64::from(offset)
                    || !(1..=100).contains(&result.limit)
                    || result.items.len() > result.limit as usize
                {
                    return Err(mismatch());
                }
                active(cancel)?;
                Ok(Reply::Found(result))
            }
            Operation::Packages => {
                let data = call(Method::OnlinePackageList, json!({}))?;
                let mut packages = Vec::new();
                for value in data["items"].as_array().ok_or_else(mismatch)? {
                    if !value["contentId"].as_str().is_some_and(slug)
                        || value["revision"].as_u64().unwrap_or_default() == 0
                    {
                        return Err(mismatch());
                    }
                    active(cancel)?;
                    if packages
                        .iter()
                        .any(|p: &Package| p.id() == value["contentId"])
                    {
                        return Err(mismatch());
                    }
                    packages.push(Package {
                        record: value.clone(),
                        managed: managed.clone(),
                        verified: Revision::inspect(&managed, value).ok(),
                        restore: None,
                    });
                }
                package::retained(&managed, &mut packages, cancel)?;
                Ok(Reply::Packages(packages))
            }
            Operation::Updates => {
                let data = call(
                    Method::OnlinePackageCheckUpdates,
                    json!({"appVersion":worker.host_version()}),
                )?;
                let mut updates = Vec::new();
                for item in data["items"].as_array().ok_or_else(mismatch)? {
                    let id = item["contentId"]
                        .as_str()
                        .filter(|s| slug(s))
                        .ok_or_else(mismatch)?;
                    let state = item["state"]
                        .as_str()
                        .ok_or_else(mismatch)?
                        .replace('_', " ");
                    let latest = item["latestRevision"]
                        .as_u64()
                        .map(|r| format!(" (r{r})"))
                        .unwrap_or_default();
                    updates.push(format!("{id} · {state}{latest}"));
                }
                Ok(Reply::Updates(updates))
            }
            Operation::Install(item) => install(&root, &managed, &item, None, worker, cancel),
            Operation::Migrate(migration) => migration.apply(&root, &managed, worker, cancel),
            Operation::Restore(package) => package::restore(&root, &managed, &package, cancel),
            Operation::Register(package, path) => {
                package::register(&root, &managed, &package, &path, cancel)
            }
            Operation::Remove(package) => {
                let review = package
                    .verified
                    .as_ref()
                    .and_then(|p| p.removal.as_ref())
                    .ok_or_else(mismatch)?;
                if package.managed != managed {
                    return Err(mismatch());
                }
                let path = managed.join("packages").join(package.id());
                if !exists(&path)? {
                    return Ok(Reply::Removed {
                        id: package.id().into(),
                        title: package.title().into(),
                    });
                }
                if Revision::inspect(&managed, &package.record)?
                    .removal
                    .as_ref()
                    != Some(review)
                {
                    return Err(mismatch());
                }
                selected_root(&root)?;
                active(cancel)?;
                let data = call(Method::OnlinePackageUninstall, json!(review));
                let present = with_snapshot(&managed, || exists(&path))
                    .ok()
                    .and_then(Result::ok);
                if present != Some(false) {
                    return Err(Failed::Unknown(
                        "Removal not confirmed. Reload Packages and check the installed revision before retrying.".into(),
                    ));
                }
                // A lost response after a completed removal is reconciled from disk.
                if let Ok(v) = data {
                    if v["contentId"] != package.id() || !v["removed"].is_boolean() {
                        return Err(mismatch());
                    }
                }
                Ok(Reply::Removed {
                    id: package.id().into(),
                    title: package.title().into(),
                })
            }
            Operation::Download(..) | Operation::Saved => unreachable!(),
        }
    }
}

fn grouped_digest(digest: &str) -> String {
    digest
        .as_bytes()
        .chunks(16)
        .filter_map(|chunk| std::str::from_utf8(chunk).ok())
        .collect::<Vec<_>>()
        .join(" ")
}

fn exists(path: &Path) -> Result<bool, Failed> {
    match path.symlink_metadata() {
        Ok(m) if m.is_file() || m.is_dir() => Ok(true),
        Ok(_) => Err(mismatch()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(storage(e)),
    }
}

pub(crate) fn directory(root: &Path, name: &str) -> Result<PathBuf, Failed> {
    let path = root.join(name);
    match fs::create_dir(&path) {
        Ok(()) => {}
        Err(e)
            if e.kind() == io::ErrorKind::AlreadyExists
                && path.symlink_metadata().is_ok_and(|m| m.is_dir()) => {}
        Err(e) => return Err(storage(e)),
    }
    if path.canonicalize().map_err(storage)? != path {
        return Err(mismatch());
    }
    Ok(path)
}

fn read(root: &Path, relative: &Path) -> Result<Value, Failed> {
    read_bound(root, relative).map(|(value, _)| value)
}

fn read_bound(root: &Path, relative: &Path) -> Result<(Value, String), Failed> {
    let path = checked_file(root, relative).map_err(storage)?;
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(storage)?
        .take(1_048_577)
        .read_to_end(&mut bytes)
        .map_err(storage)?;
    if bytes.len() > 1_048_576 {
        return Err(mismatch());
    }
    let value = serde_json::from_slice(&bytes).map_err(|_| mismatch())?;
    Ok((value, format!("{:x}", Sha256::digest(&bytes))))
}

fn verify(root: &Path, relative: &Path, size: u64, sha: &str) -> Result<PathBuf, Failed> {
    let path = checked_file(root, relative).map_err(storage)?;
    if path.metadata().map_err(storage)?.len() != size
        || !is_digest(sha)
        || !digest(&path).map_err(storage)?.eq_ignore_ascii_case(sha)
    {
        return Err(mismatch());
    }
    Ok(path)
}

const RECEIPT: &str = ".ty-plus-receipt.json";

// Explicitly reviewing a saved receipt is also the recovery path after a
// registration timeout or restart. Do not resurrect removed registrations.
fn saved(root: &Path, cancel: &AtomicBool) -> Result<Reply, Failed> {
    let mut items = Vec::new();
    let mut rejected = 0;
    let path = root.join("downloads");
    if !exists(&path)? {
        return Ok(Reply::Saved(items, rejected));
    }
    for entry in fs::read_dir(path).map_err(storage)? {
        active(cancel)?;
        let entry = entry.map_err(storage)?;
        if !entry.file_type().map_err(storage)?.is_dir() {
            continue;
        }
        let relative = Path::new("downloads").join(entry.file_name());
        if !exists(&entry.path().join(RECEIPT))? {
            continue;
        }
        match saved_item(root, &relative) {
            Ok(item) => items.push(item),
            Err(_) => rejected += 1,
        }
    }
    items.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(Reply::Saved(items, rejected))
}

fn saved_item(root: &Path, relative: &Path) -> Result<Item, Failed> {
    let (item, request) = receipt_item(root, relative)?;
    let expected = request.expected.as_ref().ok_or_else(mismatch)?;
    verify(
        root,
        Path::new(&request.destination),
        expected.size_bytes,
        &expected.sha256,
    )?;
    Ok(item)
}

fn receipt_item(root: &Path, relative: &Path) -> Result<(Item, OnlineDownloadRequest), Failed> {
    let data = read(root, &relative.join(RECEIPT))?;
    let item: Item = serde_json::from_value(data["item"].clone()).map_err(|_| mismatch())?;
    let request: OnlineDownloadRequest =
        serde_json::from_value(data["request"].clone()).map_err(|_| mismatch())?;
    let offer = Offer::review_saved(item)?;
    let Some(Action::Download(selection)) = offer
        .approval
        .as_ref()
        .and_then(|(panel, _)| panel.prompt())
    else {
        return Err(mismatch());
    };
    let (id, expected) = selection.detail();
    if request.signed.is_some()
        || request.preset_id.as_deref() != Some(id)
        || request.expected.as_ref() != Some(expected)
        || request.destination != offer.destination()
        || Path::new(offer.destination()).parent() != Some(relative)
    {
        return Err(mismatch());
    }
    Ok((offer.item, request))
}

#[derive(PartialEq, Eq)]
struct Existing {
    owner: Option<String>,
    directory: bool,
    receipt: bool,
    asset: bool,
}

// Called inside the persistence lock. Reconcile the registration before
// creating a new directory, including when the previous request lost its reply.
fn existing(root: &Path, key: &str, request: &OnlineDownloadRequest) -> Result<Existing, Failed> {
    let expected = request.expected.as_ref().ok_or_else(mismatch)?;
    let destination = Path::new(&request.destination);
    let relative = destination.parent().ok_or_else(mismatch)?;
    let owner = downloads::owner(root, key, destination, &expected.sha256).map_err(storage)?;
    let directory = exists(&root.join("downloads"))? && exists(&root.join(relative))?;
    let receipt = directory && exists(&root.join(relative).join(RECEIPT))?;
    let asset = directory && exists(&root.join(destination))?;
    if receipt && receipt_item(root, relative)?.1 != *request {
        return Err(mismatch());
    }
    if asset {
        verify(root, destination, expected.size_bytes, &expected.sha256)?;
    }
    if directory && !receipt && (owner.is_none() || !asset) {
        // A legacy file with no registration needs a verified re-fetch. Do
        // not adopt another filename, symlink or unexplained directory.
        let path = root.join(destination);
        check_inventory(
            &root.join(relative),
            &BTreeSet::from([path.with_extension("rev.json"), path]),
        )?;
    }
    Ok(Existing {
        owner,
        directory,
        receipt,
        asset,
    })
}

fn download(
    root: &Path,
    mut item: Item,
    request: OnlineDownloadRequest,
    local_only: bool,
    worker: &impl Endpoint,
    register: Register,
    cancel: &AtomicBool,
) -> Result<Reply, Failed> {
    let expected = request.expected.as_ref().ok_or_else(mismatch)?;
    let id = request.preset_id.as_deref().ok_or_else(mismatch)?;
    let key = format!("{id}-r{}", expected.revision);
    let destination = Path::new(&request.destination);
    let relative = Path::new("downloads").join(&key);
    let receipt = relative.join(RECEIPT);
    let sha = expected.sha256.to_ascii_lowercase();
    let payload = json!(request);
    let before = with_snapshot(root, || existing(root, &key, &request)).map_err(storage)??;
    active(cancel)?;
    if local_only && (!before.asset || !before.receipt) {
        return Err(mismatch());
    }
    if let (true, Some(owner)) = (before.asset, &before.owner) {
        // The original row owns its ID and all placements. Reading matching
        // CEP bytes is not a native download and creates no receipt.
        return Ok(Reply::Registered(owner.clone()));
    }
    if !before.asset || !before.receipt {
        let stage = tempfile::tempdir_in(root).map_err(storage)?;
        let managed = directory(stage.path(), "ty-plus")?;
        let result = worker.call(
            stage.path(),
            Method::OnlineDownload,
            payload.clone(),
            cancel,
        )?;
        active(cancel)?;
        if result["bytes_written"] != expected.size_bytes
            || result["destination"] != request.destination
            || !result["sha256"]
                .as_str()
                .is_some_and(|s| s.eq_ignore_ascii_case(&sha))
        {
            return Err(mismatch());
        }
        let asset = verify(&managed, destination, expected.size_bytes, &sha)?;
        let mut journal = fs::File::create_new(managed.join(&receipt)).map_err(storage)?;
        // Keep public attribution, but never save a temporary URL from the worker.
        item.thumbnail_url = None;
        item.author.url = None;
        item.license.url = None;
        let evidence = json!({"item":item,"request":payload});
        journal
            .write_all(evidence.to_string().as_bytes())
            .and_then(|()| journal.sync_all())
            .map_err(storage)?;
        drop(journal);
        if read(&managed, &receipt)? != evidence {
            return Err(mismatch());
        }
        check_inventory(
            &managed.join(&relative),
            &BTreeSet::from([
                asset.clone(),
                asset.with_extension("rev.json"),
                managed.join(&receipt),
            ]),
        )?;
        with_snapshot(root, || {
            selected_root(root)?;
            if existing(root, &key, &request)? != before {
                return Err(Failed::Changed);
            }
            active(cancel)?;
            directory(root, "downloads")?;
            if before.directory {
                // Publish only missing pieces. A receipt can be recovered by
                // re-fetching the file. Never leave a new file without a receipt.
                if !before.receipt {
                    fs::hard_link(managed.join(&receipt), root.join(&receipt)).map_err(storage)?;
                }
                if !before.asset {
                    fs::hard_link(asset, root.join(destination)).map_err(storage)?;
                }
                Ok(())
            } else {
                publish_directory(&managed.join(&relative), &root.join(&relative)).map_err(storage)
            }
        })
        .map_err(storage)??;
    } else {
        active(cancel)?;
    }
    // Registration owns its own lock. Never await it inside with_snapshot.
    let now = with_snapshot(root, || existing(root, &key, &request)).map_err(storage)??;
    if !now.receipt || !now.asset || now.owner != before.owner {
        return Err(Failed::Changed);
    }
    let path = checked_file(root, destination).map_err(storage)?;
    selected_root(root)?;
    if cancel.load(Ordering::Acquire) {
        return Err(Failed::Unchanged(
            "File saved. Registration cancelled. Review the same item to resume.".into(),
        ));
    }
    if let Some(owner) = now.owner {
        return Ok(Reply::Registered(owner));
    }
    register(root, &key, &item.title, &path, &sha)
        .map(Reply::Registered)
        .map_err(|_| {
            Failed::Unknown(
                "Registration not confirmed. Retry the same item to check its saved receipt."
                    .into(),
            )
        })
}

// An unknown file, link or superseded payload cannot be implicitly accepted.
fn check_inventory(base: &Path, allowed: &BTreeSet<PathBuf>) -> Result<(), Failed> {
    let mut pending = vec![base.to_owned()];
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(dir).map_err(storage)? {
            let entry = entry.map_err(storage)?;
            let kind = entry.file_type().map_err(storage)?;
            let path = entry.path();
            if kind.is_dir() && allowed.iter().any(|p| p.starts_with(&path)) {
                pending.push(path);
            } else if !kind.is_file() || !allowed.contains(&path) {
                return Err(Failed::Unchanged(
                    "The package contains unrecognized files. Check the package folder.".into(),
                ));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
