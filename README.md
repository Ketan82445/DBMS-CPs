# DBMS-CPs — SchemaGuard

**SchemaGuard: Database Schema Inspection, Snapshot Comparison, and Risk Analysis System**

This repository contains the DBMS Course Project (**SchemaGuard**), including the simplified terminal-based Node.js + PostgreSQL implementation (`SchemaGuard-terminal`), documentation, and project presentation/report files.

## Quick Links
- **[SchemaGuard-terminal/](./SchemaGuard-terminal)** — Simplified terminal-based application (`Node.js` + `PostgreSQL`)
- **[Quick Start Guide (README)](./SchemaGuard-terminal/README.md)** — Setup, environment variables, and run commands
- **[Complete Detailed Documentation](./SchemaGuard-terminal/DOCUMENTATION.md)** — Beginner-friendly deep dive into architecture, SQL metadata queries, JSON snapshots, Map-based diffing, rule-based risk scores, live demo script, and testing

## Running the Terminal App
```bash
cd SchemaGuard-terminal
npm install
cp .env.example .env   # Add your PostgreSQL credentials
npm start
```

## Running Tests
```bash
cd SchemaGuard-terminal
npm test
```
