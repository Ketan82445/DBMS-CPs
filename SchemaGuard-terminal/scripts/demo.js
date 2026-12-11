const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dotenv = require("dotenv");
const { Client } = require("pg");

const PROJECT_ROOT = path.join(__dirname, "..");
const DATABASE_DIR = path.join(PROJECT_ROOT, "database");
const DEFAULT_SNAPSHOTS_DIR = path.join(PROJECT_ROOT, "snapshots");

const projectEnvPath = path.join(PROJECT_ROOT, ".env");
if (fs.existsSync(projectEnvPath)) {
  dotenv.config({ path: projectEnvPath });
} else {
  dotenv.config();
}

const {
  getDatabaseConfig,
  testConnection,
  inspectSchema,
  displaySchemaInspection,
  formatDatabaseError,
  closeAllConnections
} = require("../src/database");

const {
  listSnapshots,
  saveSnapshot,
  displaySnapshotHistory
} = require("../src/snapshot");

const {
  compareSchemas,
  analyzeRisk,
  summarizeRisk,
  displayComparisonResults,
  displayRiskAnalysis
} = require("../src/analysis");

const { explainRiskReport } = require("../src/ai_explainer");

function quoteIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, "\"\"")}"`;
}

function readSqlFile(fileName) {
  return fs.readFileSync(path.join(DATABASE_DIR, fileName), "utf8");
}

function createPgClient(config, databaseName) {
  return new Client({
    host: config.host,
    port: config.port,
    database: databaseName,
    user: config.user,
    password: config.password,
    ssl: config.ssl,
    connectionTimeoutMillis: 5000
  });
}

async function ensureDatabaseExists(config) {
  const maintenanceDb = config.database === "postgres" ? "template1" : "postgres";
  const adminClient = createPgClient(config, maintenanceDb);
  await adminClient.connect();
  try {
    const existsRes = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [config.database]
    );
    if (existsRes.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE ${quoteIdentifier(config.database)}`);
      console.log(`Created PostgreSQL database "${config.database}".`);
    }
  } finally {
    await adminClient.end();
  }
}

async function executeSqlFiles(config, fileNames) {
  const client = createPgClient(config, config.database);
  await client.connect();
  try {
    await client.query("BEGIN");
    for (const fileName of fileNames) {
      const sql = readSqlFile(fileName);
      await client.query(sql);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

function cleanDemoSnapshots(snapshotsDir = DEFAULT_SNAPSHOTS_DIR) {
  if (!fs.existsSync(snapshotsDir)) return 0;
  let removedCount = 0;
  for (const entry of fs.readdirSync(snapshotsDir, { withFileTypes: true })) {
    if (entry.isFile() && /^snapshot_v\d+\.json$/i.test(entry.name)) {
      fs.unlinkSync(path.join(snapshotsDir, entry.name));
      removedCount += 1;
    }
  }
  return removedCount;
}

async function setupDemoDatabase(options = {}) {
  const config = getDatabaseConfig();
  await ensureDatabaseExists(config);
  await executeSqlFiles(config, ["demo_reset.sql", "demo_target.sql"]);

  if (options.cleanSnapshots) {
    const removed = cleanDemoSnapshots();
    console.log(`Cleared ${removed} saved snapshot file(s) from snapshots/.`);
  }

  const inspection = await inspectSchema();
  console.log(
    `Demo database "${config.database}" is ready at baseline v1 (${inspection.table_count} tables, ${inspection.column_count} columns).`
  );
  return inspection;
}

async function migrateDemoDatabase() {
  const config = getDatabaseConfig();
  await executeSqlFiles(config, ["demo_changes.sql"]);
  const inspection = await inspectSchema();
  console.log(
    `Applied demo_changes.sql to "${config.database}" (${inspection.table_count} tables, ${inspection.column_count} columns).`
  );
  return inspection;
}

async function runAllDemoOperations(options = {}) {
  const config = getDatabaseConfig();
  const tempSnapDir = fs.mkdtempSync(path.join(os.tmpdir(), "schemaguard-demo-"));

  try {
    console.log("============================================================");
    console.log("  SCHEMAGUARD END-TO-END POSTGRESQL DEMO (ALL OPERATIONS)");
    console.log("============================================================");

    console.log("\n[1/8] Setting up clean baseline PostgreSQL demo database...");
    await setupDemoDatabase({ cleanSnapshots: false });

    console.log("\n[2/8] Menu Option 1: Testing PostgreSQL connection...");
    const connInfo = await testConnection();
    console.log(
      `Connected to ${connInfo.databaseName} at ${connInfo.host}:${connInfo.port} as ${connInfo.user}`
    );

    console.log("\n[3/8] Menu Option 2: Inspecting baseline schema (v1)...");
    const v1Inspection = await inspectSchema();
    displaySchemaInspection(v1Inspection);

    console.log("\n[4/8] Menu Option 3: Capturing baseline snapshot v1...");
    const savedV1 = saveSnapshot(v1Inspection, "Demo Baseline v1", tempSnapDir);
    console.log(`Saved ${savedV1.fileName} (${savedV1.snapshot.table_count} tables)`);

    console.log("\n[5/8] Applying demo schema changes (demo_changes.sql) and capturing v2...");
    await migrateDemoDatabase();
    const v2Inspection = await inspectSchema();
    const savedV2 = saveSnapshot(v2Inspection, "Demo Migrated v2", tempSnapDir);
    console.log(`Saved ${savedV2.fileName} (${savedV2.snapshot.table_count} tables)`);

    console.log("\n[6/8] Menu Option 4: Viewing saved snapshot history...");
    const history = listSnapshots(tempSnapDir);
    displaySnapshotHistory(history.snapshots, history.warnings);

    console.log("\n[7/8] Menu Option 5: Comparing snapshots v1 -> v2...");
    const changes = compareSchemas(savedV1.snapshot.objects, savedV2.snapshot.objects);
    displayComparisonResults(savedV1.snapshot, savedV2.snapshot, changes);

    console.log("\n[8/8] Menu Option 6: Running deterministic risk analysis (v1 -> v2)...");
    const analyzedChanges = analyzeRisk(changes);
    const summary = summarizeRisk(analyzedChanges);
    displayRiskAnalysis(savedV1.snapshot, savedV2.snapshot, analyzedChanges, summary);

    if (options.withAi) {
      console.log("\n[Optional AI] Generating local Ollama explanation...");
      try {
        const explanation = await explainRiskReport({
          oldSnapshot: savedV1.snapshot,
          newSnapshot: savedV2.snapshot,
          analyzedChanges,
          summary
        });
        console.log("\n========== AI EXPLANATION ==========\n");
        console.log(explanation);
        console.log("\n====================================");
      } catch (aiError) {
        console.log(`AI explanation unavailable (${aiError.message}). Deterministic report above remains valid.`);
      }
    }

    if (!options.keepV2) {
      console.log(`\nResetting "${config.database}" back to clean v1 baseline...`);
      await executeSqlFiles(config, ["demo_reset.sql", "demo_target.sql"]);
      console.log(`"${config.database}" restored to v1 baseline for interactive testing (npm start).`);
    }
  } finally {
    fs.rmSync(tempSnapDir, { recursive: true, force: true });
    await closeAllConnections();
  }
}

function printUsage() {
  console.log("Usage:");
  console.log("  node scripts/demo.js setup [--clean-snapshots]   Create/reset demo DB to v1 baseline");
  console.log("  node scripts/demo.js migrate                     Apply v2 schema changes (demo_changes.sql)");
  console.log("  node scripts/demo.js reset [--clean-snapshots]   Reset demo DB back to v1 baseline");
  console.log("  node scripts/demo.js all [--ai] [--keep-v2]      Run all SchemaGuard operations end-to-end");
}

async function main() {
  const args = process.argv.slice(2);
  const command = (args[0] || "help").toLowerCase();
  const flags = new Set(args.slice(1));

  try {
    if (command === "setup" || command === "reset") {
      await setupDemoDatabase({ cleanSnapshots: flags.has("--clean-snapshots") });
    } else if (command === "migrate") {
      await migrateDemoDatabase();
    } else if (command === "all") {
      await runAllDemoOperations({
        withAi: flags.has("--ai"),
        keepV2: flags.has("--keep-v2")
      });
    } else {
      printUsage();
      if (command !== "help" && command !== "--help" && command !== "-h") {
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(`Demo command failed: ${formatDatabaseError(error)}`);
    process.exitCode = 1;
  } finally {
    await closeAllConnections();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  quoteIdentifier,
  ensureDatabaseExists,
  executeSqlFiles,
  setupDemoDatabase,
  migrateDemoDatabase,
  runAllDemoOperations
};
