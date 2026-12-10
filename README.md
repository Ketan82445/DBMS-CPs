# DBMS-CPs — SchemaGuard

**SchemaGuard: Database Schema Inspection, Snapshot Comparison, and Risk Analysis System**

This repository contains the DBMS Course Project (**SchemaGuard**), including the simplified cross-platform terminal application (`SchemaGuard-terminal`) for **Windows and Linux**, complete documentation, and presentation/report files.

## Quick Links
- **[SchemaGuard-terminal/](./SchemaGuard-terminal)** — Terminal-based application (`Node.js` + `PostgreSQL`)
- **[Quick Start Guide (README)](./SchemaGuard-terminal/README.md)** — Windows & Linux setup, environment variables, and run commands
- **[Complete Detailed Documentation](./SchemaGuard-terminal/DOCUMENTATION.md)** — Beginner-friendly deep dive into architecture, SQL metadata queries, JSON snapshots, Map-based diffing, rule-based risk scores, live demo script, and testing

## Running on Linux & Windows
```bash
cd SchemaGuard-terminal
npm install
```

Create `.env` from `.env.example` and set `TARGET_DB_PASSWORD`:
- **Linux:** `cp .env.example .env`
- **Windows (CMD):** `copy .env.example .env`
- **Windows (PowerShell):** `Copy-Item .env.example .env`

Start the app (both Windows & Linux):
```bash
npm start
```

Run tests (both Windows & Linux):
```bash
npm test
```
