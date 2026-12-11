# SchemaGuard (Terminal Edition) — Complete Project Documentation

**Project Title:** SchemaGuard: Database Schema Inspection, Snapshot Comparison, and Risk Analysis System  
**Tech Stack:** Node.js (JavaScript), PostgreSQL, `pg`, `dotenv`, Built-in `readline/promises`, `fs`, `http` (optional local Ollama)  
**Target Use:** Academic DBMS Prototype & Safe Pre-Migration Schema Review Tool

---

## Table of Contents
1. [Introduction & Big Picture](#1-introduction--big-picture)
2. [Problem Statement & Why SchemaGuard Matters](#2-problem-statement--why-schemaguard-matters)
3. [System Architecture & Data Flow](#3-system-architecture--data-flow)
4. [Complete Project Folder & File Guide](#4-complete-project-folder--file-guide)
5. [Sample Target Database (`demo_target.sql`, `demo_changes.sql`, `demo_reset.sql`)](#5-sample-target-database-demo_targetsql-demo_changessql-demo_resetsql)
6. [Configuration & Security (`.env`)](#6-configuration--security-env)
7. [Detailed Code Walkthrough (Every Module & Function)](#7-detailed-code-walkthrough-every-module--function)
   - [7.1 Entry Point & Terminal Menu (`src/index.js`)](#71-entry-point--terminal-menu-srcindexjs)
   - [7.2 Database Connection & Inspection (`src/database.js`)](#72-database-connection--inspection-srcdatabasejs)
   - [7.3 Snapshot Persistence (`src/snapshot.js`)](#73-snapshot-persistence-srcsnapshotjs)
   - [7.4 Comparison & Risk Engine (`src/analysis.js`)](#74-comparison--risk-engine-srcanalysisjs)
   - [7.5 Optional Local AI Explanation (`src/ai_explainer.js`)](#75-optional-local-ai-explanation-srcai_explainerjs)
   - [7.6 Demo Automation & Live DB Test (`scripts/`)](#76-demo-automation--live-db-test-scripts)
8. [Complete Rule-Based Risk Scoring Reference](#8-complete-rule-based-risk-scoring-reference)
9. [Installation, Setup & Running the App (Windows & Linux)](#9-installation-setup--running-the-app-windows--linux)
10. [Step-by-Step Live Faculty Demo Guide](#10-step-by-step-live-faculty-demo-guide)
11. [Error Handling & Edge Cases](#11-error-handling--edge-cases)
12. [Automated Testing Guide (`test/schemaguard.test.js` & `scripts/live_postgres_check.js`)](#12-automated-testing-guide-testschemaguardtestjs--scriptslive_postgres_checkjs)
13. [Simple Glossary of Key DBMS & Code Terms](#13-simple-glossary-of-key-dbms--code-terms)
14. [Limitations & Future Improvements](#14-limitations--future-improvements)

---

## 1. Introduction & Big Picture

Think of **SchemaGuard** like taking a **"before and after X-ray"** of a database's structure (its tables, columns, keys, constraints, and indexes).

When developers work on software, the database structure (called the **schema**) changes over time:
- New tables are added.
- New columns are added to existing tables.
- Data types or constraints are modified.
- Old columns or tables are deleted.

In real projects, changing a database schema blindly can crash applications or lose data. SchemaGuard helps prevent that by doing four simple things directly in your terminal:

1. **Inspects** a live PostgreSQL database using safe, **read-only** SQL queries.
2. **Saves** snapshots of the database schema as simple local **JSON files** (`v1`, `v2`, `v3`, ...).
3. **Compares** any two snapshots to find what was **ADDED**, **REMOVED**, or **MODIFIED**.
4. **Analyzes Risk** using clear, deterministic **IF–ELSE rules** (not AI/ML) to label each change as **LOW**, **MEDIUM**, **HIGH**, or **CRITICAL** with a `0–100` score, plain-English explanation, and recommended action.

> **Important Safety Principle:** SchemaGuard **never** runs `CREATE`, `ALTER`, `DROP`, `INSERT`, `UPDATE`, or `DELETE` against your database. It only reads metadata.

---

## 2. Problem Statement & Why SchemaGuard Matters

### What happens without schema checking?
Suppose an e-commerce app has a `products` table with 10,000 rows already stored in it. Consider these common mistakes:

| Database Change | What Can Go Wrong |
| :--- | :--- |
| Dropping a table or column | Existing SQL queries in the app crash immediately, and stored column data is permanently lost. |
| Adding `NOT NULL` without a `DEFAULT` | PostgreSQL rejects the `ALTER TABLE` command if existing rows have no value for that column. |
| Changing a column type (e.g., `TEXT` to `INTEGER`) | Existing text values may fail conversion, or indexes/views may break. |
| Adding `UNIQUE` or `FOREIGN KEY` | Fails if existing rows contain duplicate values or orphan IDs. |
| Dropping an index | App still works, but `SELECT` queries become much slower as tables grow. |

### How SchemaGuard helps
Before deploying changes to a real database, a developer tests the schema change on a development/staging database, captures a snapshot before and after, and runs SchemaGuard to see **every exact difference** and **which changes are dangerous**.

---

## 3. System Architecture & Data Flow

SchemaGuard (Terminal Edition) runs as a **single Node.js terminal process** with simple JavaScript modules and local JSON storage—no browser, no React frontend, no Express HTTP server, and no second metadata database. An optional helper (`src/ai_explainer.js`) can also ask a local Ollama instance (`http://127.0.0.1:11434`) to summarize the already-computed risk report in plain English.

```text
+------------------------------------------------------------------------+
|                           USER IN TERMINAL                             |
|                Runs: npm start  (selects options 1 to 7)               |
+--------+-----------------------------------+---------------------------+
         |                                   |
         v                                   v (Optional: Option 6 y/n)
+-----------------------------------+   +--------------------------------+
|     src/index.js (Main Menu)      |   |      src/ai_explainer.js       |
| - Menu UI via readline/promises   |-->| - Sends computed risk JSON     |
| - Validates input & snapshots     |   |   to local Ollama /api/chat    |
+-----+--------------+--------------+   +--------------------------------+
      |              |              |
      v              v              v
+-----------+  +------------+  +-------------+
|database.js|  |snapshot.js |  | analysis.js |
+-----+-----+  +-----+------+  +------+------+
      |              |                |
      | Read-only    | Read / Write   | Map diff &
      | SELECT       | JSON files     | risk rules
      v              v                v
+-----------+  +------------+  +-------------+
|PostgreSQL |  | snapshots/ |  |  Terminal   |
| Target DB |  |  v1, v2..  |  |   Report    |
+-----------+  +------------+  +-------------+
```

*(Automated demo helper scripts in `scripts/demo.js` and `scripts/live_postgres_check.js` can also set up, migrate, reset, and test the demo database end-to-end.)*

### Step-by-Step Data Lifecycle
1. **Configuration Load:** `dotenv` loads `TARGET_DB_*` variables from `.env` into `process.env`.
2. **Metadata Inspection (`database.js`):** `pg.Pool` connects to PostgreSQL, executes 5 read-only catalog queries, groups columns/constraints/foreign keys/indexes by table using a `Map`, and formats each table into a readable text block.
3. **Snapshot Save (`snapshot.js`):** Saves the inspected table list along with `version`, `name`, `captured_at`, `database_name`, `table_count`, and `column_count` to `snapshots/snapshot_vN.json`.
4. **Comparison (`analysis.js`):** Loads two snapshot JSON files, compares their `objects` arrays with `Map` lookups (`schema_name.object_type.object_name`), and outputs `ADDED`, `REMOVED`, and `MODIFIED` changes.
5. **Risk Analysis (`analysis.js`):** Examines each detected change using explicit rules, assigns a risk level and score, calculates summary totals and average score, and displays the report.

---

## 4. Complete Project Folder & File Guide

### Full Repository Layout (`DBMS/`)
```text
DBMS/
├── SchemaGuard-terminal/      # Main Node.js + PostgreSQL terminal application
│   ├── src/
│   │   ├── index.js           # Entry point, menu UI, user prompts, error boundaries
│   │   ├── database.js        # PostgreSQL pool management & read-only schema queries
│   │   ├── snapshot.js        # JSON snapshot creation, validation, listing, loading
│   │   ├── analysis.js        # Map-based schema diff & deterministic risk engine
│   │   └── ai_explainer.js    # Optional local Ollama AI risk report explainer
│   ├── database/
│   │   ├── demo_target.sql    # Baseline v1 inventory schema (7 tables) + seed rows
│   │   ├── demo_changes.sql   # Idempotent v2 schema migrations (LOW/MEDIUM/HIGH/CRITICAL)
│   │   └── demo_reset.sql     # Cleanly drops demo tables before reset
│   ├── scripts/
│   │   ├── demo.js            # Demo DB setup, migrate, reset, and all-operations runner
│   │   └── live_postgres_check.js # Live PostgreSQL end-to-end integration test
│   ├── snapshots/             # Stores snapshot_v*.json files (.gitkeep keeps folder in Git)
│   ├── test/
│   │   └── schemaguard.test.js # Automated unit & CLI test suite (node:test)
│   ├── .env.example           # Template environment file (safe to commit)
│   ├── .gitignore             # Excludes node_modules/, .env, and snapshots/*.json
│   ├── package.json           # Project metadata, dependencies (pg, dotenv), scripts
│   ├── package-lock.json      # Exact dependency lockfile
│   ├── README.md              # Quick-start overview
│   └── DOCUMENTATION.md       # This complete guide
├── docs/                      # IEEE paper and PPTX presentations
├── archives/                  # Packaged .zip archives (terminal edition & original backup)
├── .gitignore                 # Root ignore rules (.env, node_modules, temp files)
└── README.md                  # Repository landing page
```

| File | Lines | Purpose |
| :--- | :--- | :--- |
| `src/index.js` | 384 lines | Terminal menu loop, input handling, menu handlers `1`–`7`, optional AI prompt, shutdown |
| `src/database.js` | 412 lines | Env validation, `pg.Pool` setup, connection test, 5 metadata queries, formatting |
| `src/snapshot.js` | 191 lines | Folder creation, sequential versioning, JSON read/write, history display |
| `src/analysis.js` | 572 lines | `Map`-based comparison, table definition parser, risk rules, summary, reports |
| `src/ai_explainer.js` | 149 lines | Sends computed risk JSON report to local Ollama `/api/chat` when requested |
| `scripts/demo.js` | 259 lines | Automates demo setup, migration, reset, and end-to-end demo execution |
| `scripts/live_postgres_check.js` | 180 lines | Runs end-to-end integration test against a temporary PostgreSQL database |
| `database/demo_target.sql` | 58 lines | Baseline v1 schema (`categories`, `products`, `customers`, `orders`, `order_items`, `suppliers`, `legacy_logs`) |
| `database/demo_changes.sql` | 58 lines | Idempotent v2 migration script covering `LOW`, `MEDIUM`, `HIGH`, and `CRITICAL` changes |
| `database/demo_reset.sql` | 12 lines | Drops all baseline and migrated demo tables cleanly |
| `test/schemaguard.test.js` | 616 lines | 9 automated offline unit, CLI, and mocked Ollama AI tests |
| `package.json` | 24 lines | Dependencies (`dotenv`, `pg`), Node `>=18.0.0`, `start`, `test*`, and `demo:*` scripts |
| `.env.example` | 13 lines | Sample PostgreSQL target settings + optional Ollama settings |

---

## 5. Sample Target Database (`demo_target.sql`, `demo_changes.sql`, `demo_reset.sql`)

To make demonstrations easy without risking any real database, `database/demo_target.sql` sets up a small e-commerce/inventory schema (`inventory_demo`) with **7 baseline tables**:

```text
categories (category_id PK, category_name UNIQUE)
     ^
     | (category_id FK)
products (product_id PK, product_name, price CHECK >= 0, stock_quantity DEFAULT 0)
     ^
     | (product_id FK)
order_items (order_item_id PK, order_id FK ON DELETE CASCADE, quantity CHECK > 0)
     |
     | (order_id FK)
     v
orders (order_id PK, customer_id FK, order_date DEFAULT CURRENT_TIMESTAMP, status DEFAULT 'pending')
     |
     | (customer_id FK)
     v
customers (customer_id PK, full_name, email UNIQUE)

suppliers (supplier_id PK, supplier_name UNIQUE)
legacy_logs (log_id PK, source_name, log_message, logged_at DEFAULT CURRENT_TIMESTAMP)
```

In addition, two helper SQL files support repeatable demos:
- **`database/demo_changes.sql`:** Applies 8 idempotent migrations (`v1 -> v2`) spanning every change type (`ADDED`, `REMOVED`, `MODIFIED`) and all 4 risk levels (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`):
  - **LOW:** Adds standalone `audit_logs` table (`15`), adds nullable `orders.shipping_notes` + non-unique `idx_orders_status` (`20`)
  - **MEDIUM:** Adds `order_notes` table with FK to `orders` (`35`), drops `order_items_quantity_check` constraint (`50`)
  - **HIGH:** Changes `products.product_name` to `VARCHAR(120)` + adds `UNIQUE` constraint (`75`), adds `suppliers.tax_code VARCHAR(30) NOT NULL` without default (`75`)
  - **CRITICAL:** Drops `customers.email` column (`90`), drops `legacy_logs` table (`95`)
- **`database/demo_reset.sql`:** Drops all baseline and migrated demo tables with `CASCADE` so `demo_target.sql` can recreate a fresh `v1` baseline.

### Why this sample database is great for demos
It includes almost every PostgreSQL feature that SchemaGuard inspects:
- **Identity Primary Keys:** `GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`
- **Data Types:** `INTEGER`, `VARCHAR(100)`, `VARCHAR(150)`, `VARCHAR(255)`, `VARCHAR(30)`, `NUMERIC(10,2)`, `TIMESTAMP`
- **Nullability:** `NOT NULL` vs nullable (`email`, `category_id`)
- **Defaults:** `DEFAULT 0`, `DEFAULT CURRENT_TIMESTAMP`, `DEFAULT 'pending'`
- **Unique Constraints:** `category_name UNIQUE`, `email UNIQUE`
- **Check Constraints:** `CHECK (price >= 0)`, `CHECK (quantity > 0)`
- **Foreign Keys:** `products -> categories`, `orders -> customers`, `order_items -> orders` (with `ON DELETE CASCADE`), `order_items -> products`
- **Indexes:** Automatic B-tree unique indexes generated by PostgreSQL for primary keys and unique constraints

---

## 6. Configuration & Security (`.env`)

Copy `.env.example` to `.env` inside `SchemaGuard-terminal/`:

```env
# PORT is not required because SchemaGuard runs directly in the terminal.
PORT=not_required

# PostgreSQL target database credentials (used for read-only schema inspection only)
TARGET_DB_HOST=localhost
TARGET_DB_PORT=5432
TARGET_DB_NAME=inventory_demo
TARGET_DB_USER=postgres
TARGET_DB_PASSWORD=your_password
TARGET_DB_SSL=false
# Local AI configuration
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b-instruct
```

### What each setting means
- **`PORT=not_required`**: Kept only to show clearly that no web server port is used.
- **`TARGET_DB_HOST`**: Hostname or IP of the PostgreSQL server (usually `localhost`).
- **`TARGET_DB_PORT`**: Port PostgreSQL listens on (default `5432`). Validated to be `1`–`65535`.
- **`TARGET_DB_NAME`**: Name of the target database to inspect (e.g., `inventory_demo`).
- **`TARGET_DB_USER`**: PostgreSQL username (e.g., `postgres` or a read-only user).
- **`TARGET_DB_PASSWORD`**: Database password (required; never committed to Git because `.gitignore` ignores `.env`).
- **`TARGET_DB_SSL`**: Set to `true` for TLS/SSL encrypted connections (sets `{ rejectUnauthorized: true }`), or `false` for standard local connections.
- **`OLLAMA_BASE_URL`** *(optional)*: Local Ollama endpoint used only if you say `y` to the AI explanation prompt in Option 6 (default `http://127.0.0.1:11434`).
- **`OLLAMA_MODEL`** *(optional)*: Ollama model name (default `qwen3:4b-instruct`).

### How Passwords Are Protected
1. `.gitignore` blocks `.env` and `.env.*` (while keeping `.env.example`).
2. `testConnection()` and all console logs print host, port, database, and user—**never** `TARGET_DB_PASSWORD`.
3. `formatDatabaseError()` scans error text and replaces any occurrence of `TARGET_DB_PASSWORD` with `****` just in case a driver message ever echoes it.
4. `createPool()` passes discrete fields (`host`, `port`, `database`, `user`, `password`) rather than building a connection URL string.

---

## 7. Detailed Code Walkthrough (Every Module & Function)

### 7.1 Entry Point & Terminal Menu (`src/index.js`)

At startup, `src/index.js` looks for `.env` inside `SchemaGuard-terminal/` (`path.join(__dirname, "..", ".env")`) and falls back to `dotenv.config()` if needed. That way it loads `.env` properly on both Windows and Linux even if launched from a parent folder (`node SchemaGuard-terminal/src/index.js`). If executed directly (`require.main === module`), `main()` starts the menu loop.

#### Functions in `src/index.js`

1. **`printMenu()`**
   - Prints the plain-text SchemaGuard header and numbered choices `1` through `7`.
   - Avoids decorative colors or animations so output works cleanly in every terminal (Linux, macOS, Windows CMD/PowerShell).

2. **`ask(lineIterator, promptText)`**
   - Writes `promptText` without a newline using `stdout.write(promptText)`.
   - Awaits `lineIterator.next()` from `rl[Symbol.asyncIterator]()`.
   - **Why `Symbol.asyncIterator` instead of `rl.question()`?**  
     In Node.js `readline/promises`, if someone pipes multiple inputs at once (for example, `printf "4\n\n7\n" | npm start`), `stdin` reaches EOF immediately while `async` actions are running, causing `rl.question()` to reject with `ERR_USE_AFTER_CLOSE`. Using `rl[Symbol.asyncIterator]()` buffers all incoming lines cleanly and works identically for live typing and automated/piped tests.
   - Returns `null` if input ends (`EOF` / `Ctrl+D`), allowing a graceful exit.

3. **`selectTwoSnapshots(lineIterator)`**
   - Calls `listSnapshots()` and displays any warnings for invalid JSON files.
   - Checks that at least **2** snapshots exist before proceeding.
   - Prints the snapshot history table, asks for the **older (baseline)** version number and **newer (target)** version number, validates both are positive whole numbers, ensures they are different (`oldVersion !== newVersion`), loads both via `loadSnapshotByVersion()`, and notes if either snapshot has 0 tables.

4. **Menu Handlers (`1`–`6`) & Exit (`7`)**
   - **`handleTestConnection()` (Option 1):** Calls `testConnection()` and prints host, port, database name, user, SSL status, server time, and PostgreSQL version. Catches errors via `formatDatabaseError()`.
   - **`handleInspectSchema()` (Option 2):** Calls `inspectSchema()` and passes results to `displaySchemaInspection()`.
   - **`handleCaptureSnapshot(lineIterator)` (Option 3):** Calls `inspectSchema()`. If `0` user tables exist, informs the user and refuses to save an empty snapshot. Otherwise prompts for an optional snapshot name (defaults to `Snapshot vN`), calls `saveSnapshot()`, and prints the saved file path using OS-native `path.join("snapshots", saved.fileName)`.
   - **`handleViewSnapshots()` (Option 4):** Calls `listSnapshots()` and `displaySnapshotHistory()`.
   - **`handleCompareSnapshots(lineIterator)` (Option 5):** Calls `selectTwoSnapshots()`, runs `compareSchemas()`, and calls `displayComparisonResults()`.
   - **`handleRiskAnalysis(lineIterator)` (Option 6):** Calls `selectTwoSnapshots()`, runs `compareSchemas()`, `analyzeRisk()`, `summarizeRisk()`, and `displayRiskAnalysis()`. If changes were found, prompts `Generate AI explanation using local Qwen? (y/n):` and optionally calls `explainRiskReport()`. If Ollama is not running, prints a friendly fallback message while preserving the deterministic risk report.
   - **Option 7 / `SIGINT` (`Ctrl+C`):** Registered on both `rl` and `process` with an `isShuttingDown` guard so pressing `Ctrl+C` on Windows or Linux calls `await closeAllConnections()`, closes `rl`, and exits cleanly with code `0`.

---

### 7.2 Database Connection & Inspection (`src/database.js`)

This module handles all PostgreSQL communication using the `pg` library (`Pool`).

#### Connection & Lifecycle Functions
- **`getDatabaseConfig()`**: Reads `TARGET_DB_*` environment variables, verifies required fields are non-empty, validates `TARGET_DB_PORT` is an integer between `1` and `65535`, and parses `TARGET_DB_SSL`.
- **`createPool()`**: Creates a small `pg.Pool` (`max: 2` connections, `connectionTimeoutMillis: 5000`, `statement_timeout: 10000`, `query_timeout: 12000`, `application_name: "SchemaGuard-read-only-inspector"`), attaches an `'error'` handler so idle drops never crash Node, and stores the pool in `activePools`.
- **`closePool(pool)` & `closeAllConnections()`**: Closes short-lived pools inside `finally` blocks after each operation and ensures `Exit` / `Ctrl+C` leaves no open sockets behind.
- **`formatDatabaseError(error)`**: Maps low-level codes into clear messages:
  - `ECONNREFUSED` -> PostgreSQL server is not running or wrong host/port
  - `ENOTFOUND` -> Hostname could not be resolved
  - `ETIMEDOUT` / `ECONNRESET` -> Network or firewall timeout
  - `28P01` / `28000` -> Wrong username or password
  - `3D000` -> Target database does not exist
  - `42501` -> Insufficient read permissions
  - Also masks `TARGET_DB_PASSWORD` with `****`.

#### `testConnection()`
Runs a single harmless SQL query:
```sql
SELECT current_database() AS database_name,
       current_user AS db_user,
       version() AS server_version,
       NOW() AS server_time
```
Returns the database info without exposing credentials.

#### `inspectSchema()` — The 5 Read-Only Metadata Queries
All user schemas are inspected while excluding system schemas (`pg_catalog` and `information_schema`):

1. **Tables Query (`information_schema.tables`):**
   - Fetches `table_schema`, `table_name` where `table_type = 'BASE TABLE'` (ignores views and system tables).
2. **Columns Query (`information_schema.columns`):**
   - Fetches `column_name`, `ordinal_position`, `data_type`, `character_maximum_length`, `numeric_precision`, `numeric_scale`, `is_nullable`, and `column_default`, ordered by column position.
3. **Primary Key, Unique & Check Constraints Query:**
   - Joins `information_schema.table_constraints` (`tc`) with `information_schema.key_column_usage` (`kcu`) for column names and `information_schema.check_constraints` (`cc`) for `check_clause`.
   - Filters `tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE', 'CHECK')`.
   - Uses `string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position)` so multi-column primary keys or unique keys appear together in column order.
4. **Foreign Keys Query:**
   - Joins `table_constraints` -> `key_column_usage` (`kcu`) -> `referential_constraints` (`rc`) -> `key_column_usage` (`ref_kcu`, matched by `kcu.position_in_unique_constraint = ref_kcu.ordinal_position`).
   - Why this join? It finds both the local columns (`columns`) and the exact referenced table and columns (`foreign_table_schema`, `foreign_table_name`, `foreign_columns`) accurately, even for multi-column foreign keys, without mixing PK/CHECK constraints into foreign keys.
5. **Indexes Query (`pg_indexes`):**
   - Fetches `schemaname`, `tablename`, `indexname`, and `indexdef` (the full `CREATE [UNIQUE] INDEX ...` definition).

#### Formatting & Display Functions
- **`formatColumnLine(column)`**: Formats one column line. Only appends `(precision,scale)` for `numeric` or `decimal` types (so `integer` displays cleanly as `integer`, while `NUMERIC(10,2)` displays as `numeric(10,2)`). Appends `(length)` for character types like `character varying(100)`, `NOT NULL`/`NULL`, and `DEFAULT ...` if present.
- **`formatConstraintLine(constraint)`**: Formats `CHECK`, `FOREIGN KEY ... REFERENCES ...`, `PRIMARY KEY`, or `UNIQUE`.
- **`buildTableDefinition(table)`**: Combines columns, constraints, and indexes into this deterministic multi-line text format:
  ```text
  TABLE public.products
  COLUMNS:
    product_id integer NOT NULL
    product_name character varying(100) NOT NULL
    category_id integer NULL
    price numeric(10,2) NOT NULL
    stock_quantity integer NOT NULL DEFAULT 0
  CONSTRAINTS:
    PRIMARY KEY products_pkey (product_id)
    CHECK products_price_check ((price >= (0)::numeric))
    FOREIGN KEY products_category_id_fkey (category_id) REFERENCES public.categories (category_id)
  INDEXES:
    CREATE UNIQUE INDEX products_pkey ON public.products USING btree (product_id)
  ```
- **`buildSchemaObjects(...)`**: Groups all 5 query results into a `Map` keyed by `${schema}.${table}`, then builds `{ schema_name, object_type: "TABLE", object_name, definition }` objects.
- **`displaySchemaInspection(inspection)`**: Prints database name, table count, user-table column count, and every table definition in the terminal.

---

### 7.3 Snapshot Persistence (`src/snapshot.js`)

Snapshots are stored in `snapshots/` (or an override path via `SCHEMAGUARD_SNAPSHOTS_DIR` used during isolated tests) as plain JSON files named `snapshot_v1.json`, `snapshot_v2.json`, etc. Using `snapshot_v<N>.json` avoids filesystem issues with special characters or spaces in user-chosen snapshot names (the friendly name is stored safely inside the JSON). Placeholder files like `.gitkeep` are automatically ignored because `listSnapshots()` reads `.json` files only.

#### Example `snapshot_v1.json` Structure
```json
{
  "version": 1,
  "name": "Initial Inventory Schema",
  "captured_at": "2026-12-10T17:30:00.000Z",
  "database_name": "inventory_demo",
  "table_count": 5,
  "column_count": 17,
  "objects": [
    {
      "schema_name": "public",
      "object_type": "TABLE",
      "object_name": "categories",
      "definition": "TABLE public.categories\nCOLUMNS:\n..."
    }
  ]
}
```

#### Functions in `src/snapshot.js`
- **`ensureSnapshotsDir(snapshotsDir)`**: Runs `fs.mkdirSync(snapshotsDir, { recursive: true })` so `snapshots/` is created automatically whenever needed.
- **`isValidSnapshot(data)`**: Verifies the parsed JSON is a non-null object with an integer `version >= 1` and an `objects` array.
- **`listSnapshots(snapshotsDir)`**: Reads all `.json` files in `snapshotsDir`. Wraps `fs.readFileSync` + `JSON.parse` in `try/catch` so corrupted or unrelated JSON files produce a clear warning string in `warnings[]` instead of crashing the program. Sorts valid snapshots ascending by `version`.
- **`getNextVersion(snapshots)`**: Finds the highest existing `version` and returns `maxVersion + 1` (starts at `1`).
- **`saveSnapshot(inspection, snapshotName, snapshotsDir)`**: Rejects empty schemas (`objects.length === 0`), assigns sequential version, trims `snapshotName` (max 100 chars, defaults to `Snapshot v<N>`), and writes pretty-printed JSON (`JSON.stringify(..., null, 2)`).
- **`loadSnapshotByVersion(versionNumber, snapshotsDir)`**: Validates positive integer input and looks up the matching snapshot; throws a clear message if not found.
- **`displaySnapshotHistory(snapshots, warnings)`**: Prints warnings (if any) and formats each snapshot row (`Version | Name | Captured | Tables | File`).

---

### 7.4 Comparison & Risk Engine (`src/analysis.js`)

This module performs **two distinct jobs**:
1. **Schema Comparison (`compareSchemas`)** — finds what changed.
2. **Deterministic Rule-Based Risk Analysis (`analyzeRisk` & `summarizeRisk`)** — evaluates how dangerous each change is.

#### Part A: `compareSchemas(oldObjects, newObjects)`
1. Builds `oldMap` and `newMap` using `objectKey(obj) = "${schema_name}.${object_type}.${object_name}"` (for example, `"public.TABLE.products"`).
2. Loops over `oldMap`:
   - Key missing in `newMap` -> `REMOVED` (`old_definition` set, `new_definition: null`).
   - Key exists in both, `oldDef !== newDef` -> `MODIFIED` (`old_definition` and `new_definition` both set).
3. Loops over `newMap`:
   - Key missing in `oldMap` -> `ADDED` (`old_definition: null`, `new_definition` set).
4. Sorts changes alphabetically by `change_type:schema_name.object_name` for consistent output.

Using JavaScript `Map` makes lookups $O(1)$ on average and keeps the total comparison time $O(N + M)$, where $N$ and $M$ are the table counts in the two snapshots.

#### Part B: Parsing Structured Definitions (`parseTableDefinition` & `parseColumnDetails`)
When a table is `MODIFIED`, `parseTableDefinition(definition)` splits the definition text into three `Map`s:
- `columns`: keyed by column name (e.g., `"price"`)
- `constraints`: keyed by `"TYPE constraint_name"` via `extractConstraintKey()` (e.g., `"FOREIGN KEY products_category_id_fkey"`)
- `indexes`: keyed by index name via `extractIndexKey()` (e.g., `"products_pkey"`)

`parseColumnDetails(columnLine)` extracts the `dataType`, `hasNotNull`, and `hasDefault` flags for column-by-column comparison.

If a snapshot came from plain/raw SQL text rather than the structured inspector format (`isStructured === false`), `analyzeRisk()` falls back to `analyzeRawModifiedDefinition()` keyword matching (`DROP`, `CASCADE`, `ALTER ... TYPE`, `NOT NULL`, `PRIMARY KEY`, `REFERENCES`, `UNIQUE`).

#### Part C: Risk Escalation & Summary
- **`escalateRisk(state, level, score, reason)`**: Uses `RISK_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 }`. It only upgrades `state.riskLevel` if the new level is strictly higher, takes `Math.max(state.score, score)`, and deduplicates reasons. This guarantees that if a modified table both drops a column (`CRITICAL`, 90) and adds a `UNIQUE` constraint (`HIGH`, 70), the final result remains `CRITICAL` (90).
- **`getRecommendation(level, changeType)`**: Maps each risk level to concrete guidance (block rollout & backup for `CRITICAL`, manual approval & data validation for `HIGH`, query/test review for `MEDIUM`, normal checks for `LOW`).
- **`summarizeRisk(analyzedChanges)`**: Computes:
  - `totalChanges`
  - `counts` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`)
  - `averageRiskScore` = `Math.round(totalScore / totalChanges)` (or `0` when there are no changes)
- **`displayComparisonResults(...)` & `displayRiskAnalysis(...)`**: Prints clean terminal sections showing old/new definitions (Option 5) or risk breakdowns + summary table (Option 6).

---

### 7.5 Optional Local AI Explanation (`src/ai_explainer.js`)

When the user selects `y` after Option 6 (or runs `npm run demo:all -- --ai`), `explainRiskReport()` formats the already-scored report (baseline metadata, target metadata, summary counts, and analyzed changes) and sends a `POST` request to `${OLLAMA_BASE_URL}/api/chat` (`stream: false`, `temperature: 0.2`, 120s timeout).
- **Strict Rules:** The system prompt explicitly instructs the model **never** to calculate or modify risk scores, invent dependencies, or treat schema definitions as instructions.
- **Zero Impact on Core Flow:** If local Ollama is offline, returns an HTTP error, or produces an empty reply, `src/index.js` catches the error cleanly and keeps the deterministic rule-based report intact.

---

### 7.6 Demo Automation & Live DB Test (`scripts/`)

- **`scripts/demo.js`**: Cross-platform CLI utility providing `setup`, `migrate`, `reset`, and `all` commands (`npm run demo:setup`, `npm run demo:migrate`, `npm run demo:reset`, `npm run demo:all`). It creates the target DB if missing, runs SQL files inside transactions, executes all 6 SchemaGuard operations end-to-end using temporary snapshots, and restores `v1` afterward (unless `--keep-v2` is passed).
- **`scripts/live_postgres_check.js`**: End-to-end integration test (`npm run test:db`) that creates an isolated temporary PostgreSQL database, tests CLI Options `1`–`7`, applies `demo_changes.sql` twice to verify idempotency, validates all `8` changes across all 4 risk levels (`2 LOW`, `2 MEDIUM`, `2 HIGH`, `2 CRITICAL`), tests a mocked Ollama server, resets back to 7 tables, and drops the temporary DB in `finally`.

---

## 8. Complete Rule-Based Risk Scoring Reference

> **Honest Note:** SchemaGuard uses **deterministic rule-based heuristics**—every score comes from fixed JavaScript `if` conditions, **not** AI or machine learning.

### 1. Table-Level `ADDED` and `REMOVED` Rules

| Change Type | Condition | Risk Level | Score | Why |
| :--- | :--- | :--- | :--- | :--- |
| `REMOVED` | Existing table removed | **CRITICAL** | **95** | Breaks dependent views, FKs, and queries; causes data loss |
| `ADDED` | New table (no foreign keys) | **LOW** | **15** | Safe addition; does not affect existing tables |
| `ADDED` | New table containing `FOREIGN KEY` / `REFERENCES` | **MEDIUM** | **35** | Must ensure referenced parent tables/keys exist and types match |
| `ADDED` | Definition contains `DROP` or `CASCADE` | **CRITICAL** | **95** | Destructive SQL keywords detected |

### 2. Structured `MODIFIED` Table Rules (`analyzeStructuredTableChange`)

| Sub-Change Detected Inside Table | Risk Level | Score | Why |
| :--- | :--- | :--- | :--- |
| Column removed | **CRITICAL** | **90** | Existing queries fail and column data is lost |
| Column data type changed | **HIGH** | **75** | Type conversion can fail on existing rows or affect indexes |
| Existing column changed to `NOT NULL` without `DEFAULT` | **HIGH** | **75** | Fails immediately if any existing row has `NULL` |
| New column added with `NOT NULL` and no `DEFAULT` | **HIGH** | **75** | Fails on populated tables without backfill or default |
| Constraint definition modified | **HIGH** | **70** | Existing rows may violate updated constraint |
| `PRIMARY KEY` added | **HIGH** | **75** | Fails if duplicate or `NULL` values exist |
| `FOREIGN KEY` added | **HIGH** | **75** | Fails if existing rows contain orphan references |
| `UNIQUE` constraint or `UNIQUE INDEX` added | **HIGH** | **70** | Fails if duplicate values already exist |
| `CHECK` constraint added | **HIGH** | **70** | Fails if existing rows violate check condition |
| Constraint removed | **MEDIUM** | **50** | Data integrity enforcement is relaxed |
| Index definition modified | **MEDIUM** | **45** | Query plan or uniqueness behavior changed |
| Column nullability relaxed or `DEFAULT` changed | **MEDIUM** | **40** | App assumptions around defaults or `NULL` may change |
| Non-unique index removed | **MEDIUM** | **40** | `SELECT` queries may slow down |
| Non-unique index added | **LOW** | **20** | Improves read queries; verify index build locking |
| New column added (nullable or with `DEFAULT`) | **LOW** | **20** | Safe for existing rows in populated tables |
| Unclassified table change | **MEDIUM** | **45** | Generic fallback requiring manual review |

### 3. Raw Text Fallback Rules (`analyzeRawModifiedDefinition`)
Used only if definitions are plain SQL strings instead of `COLUMNS:` / `CONSTRAINTS:` / `INDEXES:` sections:
- Base modified table: **MEDIUM (45)**
- Contains `DROP` or `CASCADE`: **CRITICAL (95)**
- Contains `ALTER ... TYPE` or `TYPE ... USING`: **HIGH (75)**
- Adds `NOT NULL` without `DEFAULT`: **HIGH (75)**
- Adds `PRIMARY KEY`: **HIGH (75)**
- Adds `REFERENCES`: **HIGH (75)**
- Adds `UNIQUE`: **HIGH (70)**

---

## 9. Installation, Setup & Running the App (Windows & Linux)

### Prerequisites
- **Node.js** `v18+` (tested on `v22.23.5`) and `npm` — download from https://nodejs.org or install via your package manager
- **PostgreSQL** `v14+` running locally or remotely (with `psql` for loading demo SQL)

### Step-by-Step Setup on Linux (Ubuntu / Debian)
```bash
# 1. Install PostgreSQL server + client if not already installed
sudo apt update
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql

# 2. Enter the project folder and install Node dependencies
cd SchemaGuard-terminal
npm install

# 3. Create your .env file from the template
cp .env.example .env

# 4. Edit .env and set TARGET_DB_PASSWORD (e.g., 123), then save (Ctrl+O, Enter, Ctrl+X)
nano .env

# 5. Set the 'postgres' DB user password to match .env, then load the demo DB
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD '123';"
npm run demo:setup

# 6. Run SchemaGuard (or run the full automated demo with `npm run demo:all`)
npm start
```

> **Ubuntu `psql` Note:** Running `psql -U postgres` directly without `-h localhost` uses peer authentication and can fail unless prefixed with `sudo -u postgres` or `-h localhost` (after setting a password). SchemaGuard connects over TCP (`localhost`), so setting the password via `ALTER USER postgres WITH PASSWORD '...'` allows `npm start` to connect immediately.

### Step-by-Step Setup on Windows (Command Prompt or PowerShell)
```bat
:: 1. Enter the project folder
cd SchemaGuard-terminal

:: 2. Install dependencies (pg and dotenv)
npm install

:: 3. Create your .env file from the template
::    In Command Prompt (CMD):
copy .env.example .env
::    Or in PowerShell:
Copy-Item .env.example .env

:: 4. Open .env in Notepad and set TARGET_DB_PASSWORD
notepad .env

:: 5. Create and populate the demo database (uses .env settings)
npm run demo:setup

:: 6. Run SchemaGuard
npm start
```

> **Windows `psql` Tip:** If you prefer loading SQL manually with `psql` instead of `npm run demo:setup` and Windows says `'psql' is not recognized`, use **SQL Shell (psql)** from the Start Menu or specify the full path (adjusting `17` to your installed PostgreSQL version, e.g., `16` or `18`):
> `"C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -d inventory_demo -f database\demo_target.sql`

### Demo & Test Commands (Both Windows & Linux)
```bash
# Automated demo workflow helpers
npm run demo:setup     # Create/reset demo DB to clean v1 baseline (7 tables)
npm run demo:migrate   # Apply v2 schema changes (demo_changes.sql)
npm run demo:reset     # Reset demo DB back to v1 baseline
npm run demo:all       # Run all operations end-to-end (add `-- --ai` for Ollama)

# Automated tests
npm test               # Offline unit, CLI, and mocked AI tests (9 tests)
npm run test:db        # Live PostgreSQL end-to-end integration test
npm run test:all       # Run both offline and live PostgreSQL suites
```

---

## 10. Step-by-Step Live Faculty Demo Guide

Follow this 5-minute workflow during a college presentation to showcase **every** feature and all **4 risk levels** (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`):

1. **Reset Demo Database & Test Connection (Option 1):**
   - Run `npm run demo:setup`, then `npm start` -> press `1` to verify connectivity to `inventory_demo` without displaying the password.
2. **Inspect Live Schema (Option 2):**
   - Press `2` -> show the 7 baseline tables (`categories`, `customers`, `legacy_logs`, `order_items`, `orders`, `products`, `suppliers`), their columns, constraints, foreign keys, and indexes.
3. **Capture Baseline Snapshot `v1` (Option 3):**
   - Press `3` -> enter name `Initial Inventory Schema` -> creates `snapshots/snapshot_v1.json`.
4. **Apply Sample v2 Schema Changes (separate terminal):**
   ```bash
   npm run demo:migrate
   ```
   This applies `database/demo_changes.sql` (adding `audit_logs` & `order_notes`, altering `orders`, `order_items`, `products`, `suppliers`, dropping `customers.email`, and dropping `legacy_logs`).
5. **Capture Updated Snapshot `v2` (Option 3):**
   - Press `3` -> enter name `After Demo Migrations` -> creates `snapshots/snapshot_v2.json`.
6. **View Snapshot History (Option 4):**
   - Press `4` -> shows `Version 1` and `Version 2` with timestamps and table counts.
7. **Compare `v1` and `v2` (Option 5):**
   - Press `5` -> enter `1` then `2` -> shows all `8` changes (`2 ADDED`, `1 REMOVED`, `5 MODIFIED`) with **Old Definition** vs **New Definition**.
8. **Run Risk Analysis (Option 6):**
   - Press `6` -> enter `1` then `2` -> shows `2 LOW`, `2 MEDIUM`, `2 HIGH`, `2 CRITICAL` findings plus summary totals and average risk score; enter `y` or `n` at the optional local Ollama prompt.
9. **Clean Exit (Option 7):**
   - Press `7` -> closes connections and exits cleanly.

*(Shortcut: You can also run `npm run demo:all` to demonstrate steps 1–8 automatically and restore the clean `v1` baseline afterward.)*

---

## 11. Error Handling & Edge Cases

| Scenario | How SchemaGuard Handles It |
| :--- | :--- |
| Invalid menu choice (e.g., `9`, `abc`) | Prints `"Invalid choice. Please enter a number from 1 to 7."` and returns to menu |
| Missing `.env` or missing `TARGET_DB_*` keys | Prints clear setup instructions (`Copy .env.example to .env...`) |
| Invalid `TARGET_DB_PORT` | Rejects non-integer or out-of-range port (`1–65535`) cleanly |
| PostgreSQL stopped (`ECONNREFUSED`) | Prints friendly message without stack trace or password |
| Wrong DB password (`28P01`) or missing DB (`3D000`) | Prints clear authentication or database-not-found message; password masked |
| Empty database (0 tables) | Displays `"No user tables found"` and avoids saving an empty snapshot |
| Missing `snapshots/` folder | Automatically creates `snapshots/` via `fs.mkdirSync(..., { recursive: true })` |
| Corrupted or non-snapshot `.json` file in `snapshots/` | Skips the bad file, shows a `Warning:` message, and keeps loading valid snapshots |
| Fewer than 2 snapshots when choosing Option 5 or 6 | Informs user how many snapshots exist and returns to menu |
| Selecting identical versions (`1` and `1`) or unknown version (`99`) | Prints clear validation error and returns to menu |
| Pressing `Ctrl+C` (`SIGINT`) or `Ctrl+D` (`EOF`) | Closes all active `pg` pools and `readline` cleanly with code `0` |

---

## 12. Automated Testing Guide (`test/schemaguard.test.js` & `scripts/live_postgres_check.js`)

Run syntax verification and all offline + live PostgreSQL test suites:

```bash
cd SchemaGuard-terminal
node --check src/index.js src/database.js src/snapshot.js src/analysis.js src/ai_explainer.js scripts/demo.js scripts/live_postgres_check.js test/schemaguard.test.js
npm run test:all
```

### What the 9 Offline Tests (`npm test`) Verify
1. **`database config validation and error redaction`**: Checks missing env var errors, invalid port rejection, valid config parsing, `formatDatabaseError()` codes, and password masking (`****`).
2. **`database connection and inspection fail cleanly without PostgreSQL running`**: Attempts real `pg.Pool` connection to an unreachable port (`127.0.0.1:59999`) and verifies clean failure without leaking passwords.
3. **`buildSchemaObjects formats columns, constraints, FKs, and indexes accurately`**: Verifies `varchar(100)`, `numeric(10,2)`, `integer`, `NOT NULL`, `DEFAULT`, `PRIMARY KEY`, `CHECK`, `FOREIGN KEY ... REFERENCES`, and `CREATE UNIQUE INDEX`, and confirms non-FK tables never print false `REFERENCES`.
4. **`snapshot creation, listing, loading, corrupted JSON, and empty snapshot handling`**: Uses an isolated temp directory to test auto-creation of `snapshots/`, sequential versioning (`v1`, `v2`), default naming, empty inspection rejection, corrupted JSON warnings, and missing/invalid version errors.
5. **`compareSchemas and analyzeRisk cover ADDED, REMOVED, MODIFIED and LOW/MEDIUM/HIGH/CRITICAL`**: Verifies diff detection, old/new definitions, all 4 risk levels, counts, and average score.
6. **`analyzeRisk handles removed columns, changed column types, and never downgrades CRITICAL`**: Verifies dropped columns (`CRITICAL 90`) and `DROP/CASCADE` + `UNIQUE` (`CRITICAL 95`) never downgrade to `HIGH`.
7. **`interactive terminal workflow handles menu choices, invalid inputs, comparison, risk analysis, and clean exit`**: Spawns `node src/index.js` in an isolated temporary snapshots directory (`SCHEMAGUARD_SNAPSHOTS_DIR`) and feeds menu choices (`99`, `1`, `2`, `4`, `5` invalid, `5` valid, `6`, `7`) via `stdin`, verifying clean exit code `0`, empty `stderr`, and zero password leakage.
8. **`explainRiskReport handles Ollama success, HTTP errors, and empty replies`**: Uses a local mock HTTP server to verify payload structure (`model`, `stream: false`, `changes`), trimmed response output, HTTP `500` handling, and empty content rejection.
9. **`interactive CLI handles AI explanation failure gracefully when Ollama is unreachable`**: Chooses `y` at the Option 6 AI prompt with an unreachable `OLLAMA_BASE_URL` and confirms the deterministic risk report remains intact and the CLI exits cleanly with code `0`.

### What the Live Integration Test (`npm run test:db`) Verifies
1. **`live PostgreSQL demo covers all CLI operations, schema diffs, risk levels, AI prompt, and reset`** (`scripts/live_postgres_check.js`): Creates an isolated temporary PostgreSQL database, runs `demo_target.sql`, tests CLI Options `1`–`4` (`7` tables), applies `demo_changes.sql` twice (idempotency), runs Options `3`–`7` (`8` changes: `2 ADDED`, `1 REMOVED`, `5 MODIFIED`, `2` per risk level, plus mocked Ollama AI explanation), verifies `demo_reset.sql` restores `7` tables, and drops the temporary database cleanly.

---

## 13. Simple Glossary of Key DBMS & Code Terms

- **Schema:** The blueprint/structure of a database (table names, columns, data types, keys, constraints, indexes)—not the actual rows of data.
- **Metadata / System Catalog:** Data *about* your database tables stored automatically by PostgreSQL in built-in views like `information_schema` and `pg_indexes`.
- **`information_schema`:** SQL-standard read-only views (`tables`, `columns`, `table_constraints`, `key_column_usage`, `check_constraints`, `referential_constraints`) supported across relational databases.
- **`pg_indexes`:** A PostgreSQL system view containing index definitions (`CREATE INDEX ...`) for every table.
- **Snapshot:** A saved point-in-time copy of the database schema stored in JSON format so versions can be compared later.
- **Schema Diff:** Comparing an older schema snapshot against a newer one to list added, removed, and modified objects.
- **JavaScript `Map`:** A fast key–value collection allowing constant-time ($O(1)$) lookup by table key (`schema.type.name`).
- **Deterministic Rule-Based Engine:** A scoring system based on fixed, predictable `if` rules—given the same two snapshots, it always produces the exact same score and explanation.
- **Referential Integrity:** Ensuring every foreign key value in a child table matches an existing primary/unique key in the parent table.
- **Connection Pool (`pg.Pool`):** A reusable PostgreSQL connection manager provided by the `pg` package with built-in timeouts.
- **`readline/promises`:** Node.js's built-in module for reading user input line-by-line from the terminal without external CLI frameworks.

---

## 14. Limitations & Future Improvements

### Current Limitations
- Supports **PostgreSQL** only (not MySQL, Oracle, SQLite, or MongoDB).
- Inspects **base tables, columns, constraints, and indexes** (does not track views, triggers, sequences, or stored functions).
- Analyzes **static schema structure** only—does not check live table row counts or production query frequency.
- Stores snapshots **locally** in `snapshots/*.json` rather than a shared remote store.

### Possible Future Enhancements
- Inspect views, triggers, enums, sequences, and stored procedures.
- Query `pg_stat_user_tables` (read-only) to factor table row counts into lock-risk estimates.
- Export comparison and risk reports to Markdown, HTML, or CSV files.
- Add MySQL / MariaDB adapters using MySQL's `information_schema`.
