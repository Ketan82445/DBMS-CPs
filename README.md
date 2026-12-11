# DBMS-CPs — SchemaGuard

**SchemaGuard: Database Schema Inspection, Snapshot Comparison, and Risk Analysis System**

This repository contains the DBMS Course Project (**SchemaGuard**), cleanly organized into the cross-platform terminal application (`SchemaGuard-terminal`), academic documentation/presentations (`docs/`), and downloadable project archives (`archives/`).

## Repository Structure
```text
DBMS/
├── SchemaGuard-terminal/        # Main Node.js + PostgreSQL terminal application (Windows & Linux)
│   ├── src/
│   │   ├── index.js             # Terminal menu and user interaction loop
│   │   ├── database.js          # PostgreSQL connection & read-only metadata queries
│   │   ├── snapshot.js          # JSON snapshot creation, history, and loading
│   │   ├── analysis.js          # Map-based schema comparison & rule-based risk engine
│   │   └── ai_explainer.js      # Optional local Ollama AI risk report explainer
│   ├── database/
│   │   ├── demo_target.sql      # Baseline v1 inventory schema (7 tables)
│   │   ├── demo_changes.sql     # Idempotent v2 schema migrations (all risk levels)
│   │   └── demo_reset.sql       # Cleanly drops demo tables before reset
│   ├── scripts/
│   │   ├── demo.js                # Demo DB setup, migrate, reset, and all-operations runner
│   │   └── live_postgres_check.js # Live PostgreSQL end-to-end integration test
│   ├── snapshots/               # Stores captured schema snapshot JSON files locally
│   ├── test/
│   │   └── schemaguard.test.js  # Automated unit tests (npm test)
│   ├── .env.example             # Sample PostgreSQL configuration
│   ├── package.json
│   ├── README.md                # Quick-start guide (Windows & Linux)
│   └── DOCUMENTATION.md         # Full beginner-friendly technical documentation
├── docs/                        # Project report and presentation slides
│   ├── SchemaGuard_IEEE_Paper.docx
│   ├── SchemaGuard (3).pptx
│   └── dbms cp ppt.pptx
├── archives/                    # Packaged ZIP archives
│   ├── SchemaGuard-terminal.zip       # Simplified terminal project archive
│   └── SchemaGuard_complete_project.zip # Original full-stack web archive
├── .gitignore
└── README.md
```

## Quick Links
- **[SchemaGuard-terminal/](./SchemaGuard-terminal)** — Main terminal application folder
- **[Quick Start Guide](./SchemaGuard-terminal/README.md)** — Windows & Linux setup, `.env` config, and run commands
- **[Detailed Documentation](./SchemaGuard-terminal/DOCUMENTATION.md)** — Architecture, SQL metadata queries, risk scoring rules, live demo script, and glossary
- **[Academic Docs & Slides](./docs)** — IEEE paper and PPTX presentations
- **[Project Archives](./archives)** — Downloadable `.zip` packages

## Running the App (Windows & Linux)
```bash
cd SchemaGuard-terminal
npm install
```

Create `.env` from `.env.example` and set `TARGET_DB_PASSWORD`:
- **Linux:** `cp .env.example .env`
- **Windows (CMD):** `copy .env.example .env`
- **Windows (PowerShell):** `Copy-Item .env.example .env`

Start SchemaGuard, run the PostgreSQL demo, and run tests:
```bash
npm start
npm run demo:setup
npm run demo:all
npm test
npm run test:all
```
