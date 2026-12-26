//! SQLite: una conexión por hilo en modo WAL (muchos lectores, un escritor) y esquema único.
use rusqlite::Connection;
use std::{
    cell::RefCell,
    path::PathBuf,
    sync::{
        OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

static DB_PATH: OnceLock<PathBuf> = OnceLock::new();
/// Importaciones masivas: se relaja la sincronización por transacción (se sincroniza al terminar).
static BULK: AtomicBool = AtomicBool::new(false);
thread_local! { static CONN: RefCell<Option<Connection>> = const { RefCell::new(None) }; }

pub fn with<T>(f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> rusqlite::Result<T> {
    CONN.with(|cell| {
        if cell.borrow().is_none() {
            let c = Connection::open(DB_PATH.get().expect("db::init"))?;
            // synchronous=FULL: una transacción confirmada sobrevive a un corte de energía.
            c.execute_batch(&format!(
                "PRAGMA journal_mode=WAL; PRAGMA synchronous={}; PRAGMA foreign_keys=ON;
                 PRAGMA busy_timeout=15000; PRAGMA cache_size=-2000;",
                if BULK.load(Ordering::Relaxed) { "NORMAL" } else { "FULL" }
            ))?;
            *cell.borrow_mut() = Some(c);
        }
        f(cell.borrow().as_ref().unwrap())
    })
}

fn busy(e: &rusqlite::Error) -> bool {
    matches!(e, rusqlite::Error::SqliteFailure(f, _) if matches!(f.code, rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked))
}

/// Transacción de escritura. BEGIN IMMEDIATE toma el candado de escritura desde el principio:
/// así dos escritores hacen cola (busy_timeout) en vez de fallar con «database is locked» al
/// intentar promover una transacción de lectura.
pub fn write<T>(f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> rusqlite::Result<T> {
    with(|c| {
        let mut attempt = 0;
        loop {
            match c.execute_batch("BEGIN IMMEDIATE") {
                Ok(()) => break,
                Err(e) if busy(&e) && attempt < 8 => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(25 * attempt));
                }
                Err(e) => return Err(e),
            }
        }
        match f(c) {
            Ok(v) => c.execute_batch("COMMIT").map(|_| v).inspect_err(|_| drop(c.execute_batch("ROLLBACK"))),
            Err(e) => {
                let _ = c.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    })
}

pub fn bulk_mode() {
    BULK.store(true, Ordering::Relaxed);
}

/// Vacía el WAL a la base y lo sincroniza a disco.
pub fn checkpoint() {
    let _ = with(|c| c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)"));
}

pub fn schema_version() -> i64 {
    with(|c| c.query_row("PRAGMA user_version", [], |r| r.get(0))).unwrap_or(0)
}

/// Copia consistente de la base aunque haya escrituras en curso.
pub fn snapshot(dest: &std::path::Path) -> rusqlite::Result<()> {
    let _ = std::fs::remove_file(dest);
    with(|c| c.execute("VACUUM INTO ?", [dest.to_string_lossy()]).map(|_| ()))
}

/// Applies pending schema migrations. There is only the baseline v1 (the current schema); future
/// schema changes should be appended as v2, v3, ... to `MIGRATIONS`.
pub fn init(path: PathBuf) -> Result<(), String> {
    DB_PATH.set(path).ok();
    let e = |e: rusqlite::Error| e.to_string();
    let version: i64 = with(|c| c.query_row("PRAGMA user_version", [], |r| r.get(0))).map_err(e)?;
    let latest = MIGRATIONS.last().map(|m| m.0).unwrap_or(0);
    let has_tables: bool = with(|c| c.query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='users'", [], |r| r.get::<_, i64>(0)))
        .map_err(e)? > 0;
    let version = if version == 0 && has_tables { latest } else { version };
    if version > latest {
        println!("database: schema {version} is newer than this binary (baseline {latest}); using as-is");
        return Ok(());
    }
    for (n, sql) in MIGRATIONS.iter().filter(|m| m.0 > version) {
        write(|c| c.execute_batch(&format!("{sql}\nPRAGMA user_version={n};"))).map_err(|x| format!("migration {n} failed: {x}"))?;
        println!("migration: schema updated to version {n}");
    }
    Ok(())
}

const MIGRATIONS: &[(i64, &str)] = &[(1, SCHEMA)];

const SCHEMA: &str = r#"
CREATE TABLE users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')),
  role TEXT NOT NULL DEFAULT 'editor', oidc_sub TEXT, email TEXT);
CREATE UNIQUE INDEX users_oidc_sub ON users(oidc_sub) WHERE oidc_sub IS NOT NULL;
CREATE TABLE oidc_states(
  state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, nonce TEXT NOT NULL, expires TEXT NOT NULL);
CREATE TABLE sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TEXT NOT NULL);
CREATE TABLE oauth_clients(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE oauth_grants(
  id INTEGER PRIMARY KEY, client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, read_only INTEGER NOT NULL DEFAULT 1,
  folders TEXT, refresh_hash TEXT UNIQUE, refresh_expires TEXT,
  created TEXT NOT NULL DEFAULT (datetime('now')), last_used TEXT);
CREATE TABLE api_tokens(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')), last_used TEXT,
  read_only INTEGER NOT NULL DEFAULT 0, expires TEXT, folders TEXT,
  grant_id INTEGER REFERENCES oauth_grants(id) ON DELETE CASCADE);
CREATE TABLE oauth_codes(
  code_hash TEXT PRIMARY KEY, grant_id INTEGER NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, expires TEXT NOT NULL);
-- Tags, correspondents and document types share one table: kind = tag | correspondent | doctype
CREATE TABLE labels(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, color TEXT NOT NULL DEFAULT '#64748b',
  is_inbox INTEGER NOT NULL DEFAULT 0, parent_id INTEGER REFERENCES labels(id) ON DELETE SET NULL,
  match TEXT NOT NULL DEFAULT '', algo TEXT NOT NULL DEFAULT 'none', insensitive INTEGER NOT NULL DEFAULT 1,
  is_person INTEGER NOT NULL DEFAULT 0, UNIQUE(kind, name));
CREATE TABLE folders(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE,
  parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX folders_name ON folders(coalesce(parent_id, 0), name);
CREATE TABLE documents(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL, added TEXT NOT NULL DEFAULT (datetime('now')), modified TEXT NOT NULL DEFAULT (datetime('now')),
  correspondent_id INTEGER REFERENCES labels(id) ON DELETE SET NULL,
  doctype_id INTEGER REFERENCES labels(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL, mime TEXT NOT NULL, ext TEXT NOT NULL,
  size INTEGER NOT NULL, pages INTEGER NOT NULL DEFAULT 0, sha256 TEXT UNIQUE NOT NULL,
  has_archive INTEGER NOT NULL DEFAULT 0, has_thumb INTEGER NOT NULL DEFAULT 0,
  summary TEXT, custom TEXT NOT NULL DEFAULT '{}', deleted_at TEXT,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, is_private INTEGER NOT NULL DEFAULT 0,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL, suggest TEXT NOT NULL DEFAULT '{}');
CREATE INDEX documents_created ON documents(created);
CREATE INDEX documents_corr ON documents(correspondent_id);
CREATE INDEX documents_type ON documents(doctype_id);
CREATE INDEX documents_folder ON documents(folder_id);
CREATE TABLE document_tags(
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY(doc_id, tag_id)) WITHOUT ROWID;
CREATE INDEX document_tags_tag ON document_tags(tag_id);
CREATE TABLE notes(
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  text TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE jobs(
  id INTEGER PRIMARY KEY, path TEXT NOT NULL, filename TEXT NOT NULL, source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', error TEXT, doc_id INTEGER, meta TEXT NOT NULL DEFAULT '{}',
  created TEXT NOT NULL DEFAULT (datetime('now')), started TEXT, finished TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, user_id INTEGER);
CREATE INDEX jobs_status ON jobs(status);
CREATE TABLE webhooks(
  id INTEGER PRIMARY KEY, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '*', secret TEXT NOT NULL DEFAULT '',
  last_status TEXT, last_at TEXT);
CREATE TABLE audit(
  id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), user_id INTEGER, username TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '');
CREATE INDEX audit_at ON audit(at);
CREATE TABLE outbox(
  id INTEGER PRIMARY KEY, hook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE, body TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE views(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
  query TEXT NOT NULL, route TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE shares(
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT UNIQUE NOT NULL, expires TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX shares_doc ON shares(doc_id);
CREATE TABLE versions(
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  original_name TEXT NOT NULL, mime TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL, pages INTEGER NOT NULL,
  sha256 TEXT NOT NULL, has_archive INTEGER NOT NULL DEFAULT 0, since TEXT NOT NULL, replaced TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(doc_id, n));
CREATE TABLE reminders(
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (datetime('now')), fired TEXT);
CREATE INDEX reminders_due ON reminders(at) WHERE fired IS NULL;
CREATE TABLE bundles(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT (datetime('now')), updated TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE bundle_items(
  id INTEGER PRIMARY KEY, bundle_id INTEGER NOT NULL REFERENCES bundles(id) ON DELETE CASCADE, label TEXT NOT NULL,
  doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL, position INTEGER NOT NULL DEFAULT 0);
CREATE INDEX bundle_items_bundle ON bundle_items(bundle_id);
CREATE TABLE bundle_shares(
  id INTEGER PRIMARY KEY, bundle_id INTEGER NOT NULL REFERENCES bundles(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT UNIQUE NOT NULL, expires TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE push_subs(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, folders TEXT,
  lang TEXT NOT NULL DEFAULT 'en', created TEXT NOT NULL DEFAULT (datetime('now')), last_status TEXT);
CREATE VIRTUAL TABLE docs_fts USING fts5(
  title, content, content='documents', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER docs_ai AFTER INSERT ON documents BEGIN
  INSERT INTO docs_fts(rowid, title, content) VALUES (new.id, new.title, new.content); END;
CREATE TRIGGER docs_ad AFTER DELETE ON documents BEGIN
  INSERT INTO docs_fts(docs_fts, rowid, title, content) VALUES ('delete', old.id, old.title, old.content); END;
CREATE TRIGGER docs_au AFTER UPDATE OF title, content ON documents BEGIN
  INSERT INTO docs_fts(docs_fts, rowid, title, content) VALUES ('delete', old.id, old.title, old.content);
  INSERT INTO docs_fts(rowid, title, content) VALUES (new.id, new.title, new.content); END;
CREATE VIRTUAL TABLE docs_vocab USING fts5vocab(docs_fts, 'row');
"#;
