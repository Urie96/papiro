# Contributing

Issues and pull requests are welcome. A few things keep Papiro what it is:

- **Small and boring beats clever.** One binary, SQLite, no new services. A new dependency needs a reason.
- **Never lose a document.** Anything that touches ingest, storage, backup or migrations needs a test or a reproducible check (see `bench/tools/crash_papiro.sh` and `papiro verify`).
- **Schema changes** go in a new entry in `MIGRATIONS` (`src/db.rs`). Never edit a migration that has shipped.
- **Measure, don't guess.** Performance claims in the README come from `bench/`. If you change them, include the numbers and how you got them.

The website and live demo live in [`site/`](site/): `python3 site/build.py` builds them into `site/dist` (the demo is the real `web/` UI with a fake API in `site/demo.js`).

The UI is Vite + Preact + TypeScript, with htm templates, in `web/src/`. It builds into `web/dist/`, which is embedded into the binary.

```bash
npm ci && npm run build          # typecheck + build UI into web/dist
cargo test                       # unit tests
cargo run                        # serve the built UI on :8000
npm run dev                      # Vite dev server on :5173, proxies the API to :8000
PAPIRO_WEB_DIR=web/dist cargo run  # optional: serve the built UI from disk without rebuilding Rust
```

Run `cargo run` in one terminal and `npm run dev` in another for hot reload while editing `web/src/`.

The UI ships in English, Spanish and Simplified Chinese: English strings live in the code wrapped in `t()`, and each language is a dictionary keyed by the English text (see `web/src/i18n.ts`). **New languages are very welcome.** Some code comments are still in Spanish; new ones should be in English.
