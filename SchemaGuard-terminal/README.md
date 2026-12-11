# SchemaGuard (Terminal Edition)

**Database Schema Inspection, Snapshot Comparison, and Risk Analysis System**

> **Full Detailed Guide:** Read [DOCUMENTATION.md](./DOCUMENTATION.md) for a complete, beginner-friendly walkthrough of every module, SQL query, risk scoring rule, live faculty demo steps, and terminology glossary.

## 1. What is SchemaGuard?
SchemaGuard is a lightweight terminal-based Node.js tool that inspects a live PostgreSQL database, saves versioned schema snapshots as JSON files, compares two schema versions, and evaluates migration risks using clear rule-based checks.

## 2. What Problem Does It Solve?
Changing database tables directly in production can break application queries, fail on existing rows, or cause data loss (for example, dropping a column or adding `NOT NULL` without a default). SchemaGuard helps developers capture schema versions before and after a change, see exact differences, and identify high-risk changes before deployment.

## 3. Implemented Functionalities
- **Database Connection Testing:** Verifies connectivity to a target PostgreSQL database without exposing the password.
- **Read-Only Schema Inspection:** Reads tables, columns, data types, `NOT NULL`, default values, primary keys, foreign keys, unique/check constraints, and indexes using `information_schema` and `pg_indexes`.
- **JSON Snapshot Storage:** Saves sequential versioned schema snapshots (`snapshot_v1.json`, `snapshot_v2.json`, ...) in the `snapshots/` folder.
- **Snapshot History Viewer:** Displays saved snapshot versions, names, timestamps, and table counts.
- **Schema Comparison:** Compares any two snapshots using JavaScript `Map` lookups to detect `ADDED`, `REMOVED`, and `MODIFIED` objects with old and new definitions.
- **Rule-Based Risk Analysis:** Scores each change (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), explains the reason, suggests a recommended action, and prints summary statistics.
- **Optional Local AI Explanation:** In Option 6 (or `npm run demo:all -- --ai`), optionally sends the already-computed risk report to a local Ollama model (`src/ai_explainer.js`) for a plain-English summary without changing deterministic scores.

> Note: Risk scoring uses deterministic rule-based checks (not AI/ML), local AI explanation is strictly optional and read-only, and SchemaGuard never runs `ALTER`, `DROP`, `CREATE`, `INSERT`, `UPDATE`, or `DELETE` on your target database.

## 4. Technologies Used
- **Node.js** (JavaScript runtime + built-in `readline/promises`, `fs`, `path`)
- **PostgreSQL** (Target relational database)
- **pg** (PostgreSQL client library for Node.js)
- **dotenv** (Loads database settings from `.env`)

## 5. Project Folder Structure
```text
SchemaGuard-terminal/
├── src/
│   ├── index.js        # Main terminal menu and user interaction loop
│   ├── database.js     # PostgreSQL connection and read-only metadata queries
│   ├── snapshot.js     # Save, list, and load JSON schema snapshots
│   ├── analysis.js     # Map-based schema comparison and rule-based risk engine
│   └── ai_explainer.js # Optional local Ollama AI risk report explainer
├── database/
│   ├── demo_target.sql  # Baseline v1 inventory schema + seed data (7 tables)
│   ├── demo_changes.sql # Idempotent v2 schema migrations (LOW/MEDIUM/HIGH/CRITICAL)
│   └── demo_reset.sql   # Drops demo tables cleanly to reset back to baseline
├── scripts/
│   ├── demo.js               # Cross-platform demo setup, migration, reset & all-operations runner
│   └── live_postgres_check.js # Live PostgreSQL end-to-end integration test
├── snapshots/         # Automatically stores captured snapshot JSON files (.gitkeep keeps folder in Git)
├── test/
│   └── schemaguard.test.js # Automated unit tests (node --test)
├── .env.example       # Sample environment configuration
├── .gitignore
├── package.json
├── README.md
└── DOCUMENTATION.md   # Detailed project guide, code walkthrough, and risk rule reference
```

## 6. How the Application Works
```text
+--------------------+     Read-only SELECT     +------------------------+
|  Terminal Menu     | -----------------------> |  PostgreSQL Target DB  |
|  (src/index.js)    |                          |  (e.g. inventory_demo) |
+---------+----------+                          +------------------------+
          |
          +---> src/database.js  --> Inspects tables, columns, keys, indexes
          |
          +---> src/snapshot.js  --> Saves & reads snapshots/snapshot_v*.json
          |
          +---> src/analysis.js  --> Compares snapshots & runs risk rules
```

1. **Inspect & Capture:** `database.js` reads the target database schema and `snapshot.js` writes it to `snapshots/snapshot_v1.json`.
2. **Modify Schema (Demo):** You manually alter a table in your PostgreSQL demo database, then capture `snapshot_v2.json`.
3. **Compare & Analyze:** `analysis.js` compares `v1` and `v2`, finds `ADDED`/`REMOVED`/`MODIFIED` tables, and assigns risk levels (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).

## 7. Database Setup (Windows & Linux)
1. Ensure PostgreSQL is installed and running.
2. Create a demo target database named `inventory_demo`:
   ```sql
   CREATE DATABASE inventory_demo;
   ```
3. Load the sample tables into `inventory_demo`:
   - **Linux (Ubuntu / Debian):**
     ```bash
     # If PostgreSQL isn't installed yet: sudo apt update && sudo apt install -y postgresql postgresql-contrib
     sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'your_password';"
     sudo -u postgres psql -c "CREATE DATABASE inventory_demo;"
     sudo -u postgres psql -d inventory_demo -f database/demo_target.sql
     ```
   - **Windows (CMD / PowerShell):**
     ```bat
     psql -U postgres -d inventory_demo -f database\demo_target.sql
     ```
     *(If `psql` is not in your Windows PATH, use SQL Shell `psql` or `"C:\Program Files\PostgreSQL\17\bin\psql.exe"` — adjust the version folder `16`/`17`/`18` if needed.)*

## 8. Environment Configuration
Create `.env` from `.env.example` inside `SchemaGuard-terminal/` and set your PostgreSQL password:

- **Linux:**
  ```bash
  cp .env.example .env
  ```
- **Windows (CMD):**
  ```bat
  copy .env.example .env
  ```
- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```

Example `.env`:
```env
PORT=not_required
TARGET_DB_HOST=localhost
TARGET_DB_PORT=5432
TARGET_DB_NAME=inventory_demo
TARGET_DB_USER=postgres
TARGET_DB_PASSWORD=your_password
TARGET_DB_SSL=false
```

## 9. Installation Commands (Windows & Linux)
```bash
cd SchemaGuard-terminal
npm install
```

## 10. Execution & Demo Commands (Windows & Linux)
```bash
npm start
```

### Demo Database & All-Operations Commands
Make sure `.env` is configured first, then use the built-in cross-platform demo scripts:
```bash
# 1. Create (if missing) and load the clean v1 baseline demo database (7 tables)
npm run demo:setup

# 2. Run every SchemaGuard operation end-to-end against PostgreSQL (v1 -> migrate -> v2 -> compare -> risk -> reset)
npm run demo:all

#    Optional: include local Ollama AI explanation during demo:all
npm run demo:all -- --ai

# 3. For step-by-step interactive testing with `npm start`:
#    - Run `npm run demo:setup` -> in `npm start` run Options 1, 2, 3 (save v1)
#    - Run `npm run demo:migrate` -> in `npm start` run Options 3 (save v2), 4, 5, 6, 7
npm run demo:migrate

# 4. Reset demo database back to clean v1 baseline anytime
npm run demo:reset
```

### Automated Tests
```bash
# Unit & offline CLI workflow tests (no PostgreSQL required)
npm test

# Live PostgreSQL integration test (uses .env credentials with an isolated temporary DB)
npm run test:db

# Run both offline unit tests and live PostgreSQL integration test
npm run test:all
```

## 11. How to Use Each Menu Option
1. **Test Database Connection:** Checks if `.env` credentials can reach PostgreSQL.
2. **Inspect Database Schema:** Prints every user table, column, constraint, and index in the terminal.
3. **Capture New Schema Snapshot:** Inspects the database, asks for a snapshot name, and saves `snapshots/snapshot_vN.json`.
4. **View Saved Snapshots:** Lists all saved snapshots with version numbers, names, and capture times.
5. **Compare Two Schema Snapshots:** Lets you select two versions and prints `ADDED`, `REMOVED`, and `MODIFIED` objects with old/new definitions.
6. **Perform Risk Analysis:** Scores each detected change (`LOW`–`CRITICAL`), prints reasons and recommended actions, shows total/average risk metrics, and optionally asks whether to generate a local Ollama AI explanation (`y/n`).
7. **Exit:** Closes any open database connections and exits cleanly.

## 12. Example Terminal Output
```text
========================================
           SCHEMAGUARD
    Database Schema Risk Analyzer
========================================

1. Test Database Connection
2. Inspect Database Schema
3. Capture New Schema Snapshot
4. View Saved Snapshots
5. Compare Two Schema Snapshots
6. Perform Risk Analysis
7. Exit

Enter your choice: 6

Risk Analysis Report: v1 (Initial schema) -> v2 (Added sku and dropped email)
Note: Uses deterministic rule-based checks (not AI/ML). No SQL was executed.
============================================================

------------------------------------------------------------
Object Name : public.products (TABLE)
Change Type : MODIFIED
Risk Level  : HIGH
Risk Score  : 75/100
Reason(s)   :
  - New column "sku" is NOT NULL without a DEFAULT; populated tables need a default or backfill.
Action      : Require manual review, validate existing data, and prepare a rollback plan before deployment.

============================================================
RISK SUMMARY
Total Detected Changes : 1
LOW Risks              : 0
MEDIUM Risks           : 0
HIGH Risks             : 1
CRITICAL Risks         : 0
Average Risk Score     : 75/100
============================================================
```

## 13. Limitations
- Supports PostgreSQL databases only (not MySQL, SQLite, or MongoDB).
- Tracks base tables, columns, constraints, and indexes (does not track views, triggers, or stored procedures).
- Uses static rule-based risk heuristics rather than live table row counts or query log analysis.
- Stores snapshots locally on disk as JSON files rather than in a central team server.

## 14. Future Improvements
- Inspect views, sequences, functions, and triggers.
- Export comparison and risk reports to Markdown or CSV files.
- Support optional row-count estimation from `pg_stat_user_tables` to assess lock duration.
- Add MySQL / MariaDB inspection support.
