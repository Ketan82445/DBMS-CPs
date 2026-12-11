const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const dotenv = require("dotenv");
const { Client } = require("pg");

const PROJECT_ROOT = path.join(__dirname, "..");
const projectEnvPath = path.join(PROJECT_ROOT, ".env");
if (fs.existsSync(projectEnvPath)) {
  dotenv.config({ path: projectEnvPath });
} else {
  dotenv.config();
}

const { getDatabaseConfig, inspectSchema, closeAllConnections } = require("../src/database");
const { quoteIdentifier, ensureDatabaseExists, executeSqlFiles } = require("./demo");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "schemaguard-live-test-"));
}

function runCliSession(inputs, envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["src/index.js"], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        ...envOverrides
      }
    });

    let stdoutText = "";
    let stderrText = "";

    child.stdout.on("data", (chunk) => { stdoutText += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderrText += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdoutText, stderrText }));

    child.stdin.write(inputs.join("\n") + "\n");
    child.stdin.end();
  });
}

async function dropDatabaseIfExists(baseConfig, dbName) {
  const admin = new Client({
    host: baseConfig.host,
    port: baseConfig.port,
    database: "postgres",
    user: baseConfig.user,
    password: baseConfig.password,
    ssl: baseConfig.ssl,
    connectionTimeoutMillis: 5000
  });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(dbName)} WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

test("live PostgreSQL demo covers all CLI operations, schema diffs, risk levels, AI prompt, and reset", async () => {
  const baseConfig = getDatabaseConfig();
  const tempDbName = `schemaguard_test_${process.pid}_${Date.now()}`;
  const tempConfig = { ...baseConfig, database: tempDbName };
  const tempSnapDir = makeTempDir();

  const mockOllama = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk.toString(); });
    req.on("end", () => {
      assert.equal(req.url, "/api/chat");
      const parsed = JSON.parse(body);
      assert.equal(parsed.stream, false);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        message: {
          content: "1. Executive Summary\nMocked live-DB explanation verified."
        }
      }));
    });
  });

  await new Promise((resolve) => mockOllama.listen(0, "127.0.0.1", resolve));
  const { port: mockPort } = mockOllama.address();

  const originalEnvDb = process.env.TARGET_DB_NAME;

  try {
    // 1. Create isolated test database and load baseline demo_target.sql
    await ensureDatabaseExists(tempConfig);
    await executeSqlFiles(tempConfig, ["demo_reset.sql", "demo_target.sql"]);

    process.env.TARGET_DB_NAME = tempDbName;
    const baselineInspection = await inspectSchema();
    assert.equal(baselineInspection.table_count, 7);
    assert.deepEqual(
      baselineInspection.objects.map((o) => o.object_name),
      ["categories", "customers", "legacy_logs", "order_items", "orders", "products", "suppliers"]
    );

    const cliEnv = {
      TARGET_DB_NAME: tempDbName,
      SCHEMAGUARD_SNAPSHOTS_DIR: tempSnapDir,
      OLLAMA_BASE_URL: `http://127.0.0.1:${mockPort}`,
      OLLAMA_MODEL: "qwen3:4b-instruct"
    };

    // 2. Run CLI Options 1 (Test Connection), 2 (Inspect), 3 (Save v1), 4 (View), 7 (Exit)
    const session1 = await runCliSession([
      "1", "",
      "2", "",
      "3", "Baseline v1", "",
      "4", "",
      "7"
    ], cliEnv);

    assert.equal(session1.code, 0);
    assert.equal(session1.stderrText, "");
    assert.equal(session1.stdoutText.includes(baseConfig.password), false);
    assert.match(session1.stdoutText, /Connection successful!/);
    assert.match(session1.stdoutText, /Tables found: 7/);
    assert.match(session1.stdoutText, /Snapshot saved successfully!/);
    assert.match(session1.stdoutText, /Version\s+: 1/);
    assert.match(session1.stdoutText, /Version 1 \| Name: Baseline v1/);

    // 3. Apply demo_changes.sql twice to confirm idempotency
    await executeSqlFiles(tempConfig, ["demo_changes.sql"]);
    await executeSqlFiles(tempConfig, ["demo_changes.sql"]);

    // 4. Run CLI Options 3 (Save v2), 4 (View), 5 (Compare), 6 (Risk + mocked AI), 7 (Exit)
    const session2 = await runCliSession([
      "3", "Migrated v2", "",
      "4", "",
      "5", "1", "2", "",
      "6", "1", "2", "y", "",
      "7"
    ], cliEnv);

    assert.equal(session2.code, 0);
    assert.equal(session2.stderrText, "");
    assert.equal(session2.stdoutText.includes(baseConfig.password), false);
    assert.match(session2.stdoutText, /Version\s+: 2/);
    assert.match(session2.stdoutText, /Total Changes: 8 \(ADDED: 2, REMOVED: 1, MODIFIED: 5\)/);
    assert.match(session2.stdoutText, /Object: public\.audit_logs \(TABLE\)/);
    assert.match(session2.stdoutText, /Object: public\.order_notes \(TABLE\)/);
    assert.match(session2.stdoutText, /Object: public\.legacy_logs \(TABLE\)/);
    assert.match(session2.stdoutText, /Total Detected Changes : 8/);
    assert.match(session2.stdoutText, /LOW Risks\s+: 2/);
    assert.match(session2.stdoutText, /MEDIUM Risks\s+: 2/);
    assert.match(session2.stdoutText, /HIGH Risks\s+: 2/);
    assert.match(session2.stdoutText, /CRITICAL Risks\s+: 2/);
    assert.match(session2.stdoutText, /AI EXPLANATION/);
    assert.match(session2.stdoutText, /Mocked live-DB explanation verified\./);

    // 5. Verify reset back to baseline v1
    await executeSqlFiles(tempConfig, ["demo_reset.sql", "demo_target.sql"]);
    const resetInspection = await inspectSchema();
    assert.equal(resetInspection.table_count, 7);
    assert.deepEqual(
      resetInspection.objects.map((o) => o.object_name),
      ["categories", "customers", "legacy_logs", "order_items", "orders", "products", "suppliers"]
    );
  } finally {
    if (originalEnvDb === undefined) {
      delete process.env.TARGET_DB_NAME;
    } else {
      process.env.TARGET_DB_NAME = originalEnvDb;
    }
    await closeAllConnections();
    await new Promise((resolve) => mockOllama.close(resolve));
    await dropDatabaseIfExists(baseConfig, tempDbName).catch(() => {});
    fs.rmSync(tempSnapDir, { recursive: true, force: true });
  }
});
