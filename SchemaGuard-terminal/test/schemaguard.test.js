const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const {
  getDatabaseConfig,
  buildSchemaObjects,
  formatDatabaseError,
  testConnection,
  inspectSchema
} = require("../src/database");

const {
  listSnapshots,
  saveSnapshot,
  loadSnapshotByVersion
} = require("../src/snapshot");

const {
  compareSchemas,
  analyzeRisk,
  summarizeRisk
} = require("../src/analysis");

const PROJECT_ROOT = path.join(__dirname, "..");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "schemaguard-test-"));
}

function buildSampleObjectsV1() {
  return buildSchemaObjects(
    [
      { table_schema: "public", table_name: "categories" },
      { table_schema: "public", table_name: "products" },
      { table_schema: "public", table_name: "legacy_logs" }
    ],
    [
      {
        table_schema: "public",
        table_name: "categories",
        column_name: "category_id",
        data_type: "integer",
        character_maximum_length: null,
        numeric_precision: 32,
        numeric_scale: 0,
        is_nullable: "NO",
        column_default: null
      },
      {
        table_schema: "public",
        table_name: "products",
        column_name: "product_id",
        data_type: "integer",
        character_maximum_length: null,
        numeric_precision: 32,
        numeric_scale: 0,
        is_nullable: "NO",
        column_default: null
      },
      {
        table_schema: "public",
        table_name: "products",
        column_name: "product_name",
        data_type: "character varying",
        character_maximum_length: 100,
        numeric_precision: null,
        numeric_scale: null,
        is_nullable: "NO",
        column_default: null
      },
      {
        table_schema: "public",
        table_name: "products",
        column_name: "price",
        data_type: "numeric",
        character_maximum_length: null,
        numeric_precision: 10,
        numeric_scale: 2,
        is_nullable: "NO",
        column_default: "0"
      },
      {
        table_schema: "public",
        table_name: "legacy_logs",
        column_name: "log_id",
        data_type: "integer",
        character_maximum_length: null,
        numeric_precision: 32,
        numeric_scale: 0,
        is_nullable: "NO",
        column_default: null
      }
    ],
    [
      {
        table_schema: "public",
        table_name: "categories",
        constraint_name: "categories_pkey",
        constraint_type: "PRIMARY KEY",
        columns: "category_id",
        check_clause: null
      },
      {
        table_schema: "public",
        table_name: "products",
        constraint_name: "products_pkey",
        constraint_type: "PRIMARY KEY",
        columns: "product_id",
        check_clause: null
      },
      {
        table_schema: "public",
        table_name: "products",
        constraint_name: "products_price_check",
        constraint_type: "CHECK",
        columns: null,
        check_clause: "(price >= 0)"
      }
    ],
    [
      {
        table_schema: "public",
        table_name: "products",
        constraint_name: "products_category_id_fkey",
        columns: "category_id",
        foreign_table_schema: "public",
        foreign_table_name: "categories",
        foreign_columns: "category_id"
      }
    ],
    [
      {
        table_schema: "public",
        table_name: "products",
        index_name: "products_pkey",
        index_definition: "CREATE UNIQUE INDEX products_pkey ON public.products USING btree (product_id)"
      }
    ]
  );
}

test("database config validation and error redaction", () => {
  const backup = { ...process.env };
  try {
    delete process.env.TARGET_DB_HOST;
    delete process.env.TARGET_DB_NAME;
    delete process.env.TARGET_DB_USER;
    delete process.env.TARGET_DB_PASSWORD;

    assert.throws(() => getDatabaseConfig(), /Database configuration is incomplete/);

    process.env.TARGET_DB_HOST = "localhost";
    process.env.TARGET_DB_NAME = "inventory_demo";
    process.env.TARGET_DB_USER = "postgres";
    process.env.TARGET_DB_PASSWORD = "SuperSecretPassword123";
    process.env.TARGET_DB_PORT = "invalid_port";

    assert.throws(() => getDatabaseConfig(), /Invalid TARGET_DB_PORT/);

    process.env.TARGET_DB_PORT = "5432";
    const config = getDatabaseConfig();
    assert.equal(config.port, 5432);
    assert.equal(config.ssl, false);

    const leakedMsg = formatDatabaseError(new Error("Auth failed for SuperSecretPassword123"));
    assert.equal(leakedMsg.includes("SuperSecretPassword123"), false);
    assert.equal(leakedMsg.includes("****"), true);
    assert.match(formatDatabaseError({ code: "ECONNREFUSED" }), /Could not connect to PostgreSQL/);
    assert.match(formatDatabaseError({ code: "28P01" }), /authentication failed/i);
    assert.match(formatDatabaseError({ code: "3D000" }), /does not exist/i);
  } finally {
    process.env = backup;
  }
});

test("database connection and inspection fail cleanly without PostgreSQL running", async () => {
  const backup = { ...process.env };
  try {
    process.env.TARGET_DB_HOST = "127.0.0.1";
    process.env.TARGET_DB_PORT = "59999";
    process.env.TARGET_DB_NAME = "inventory_demo";
    process.env.TARGET_DB_USER = "postgres";
    process.env.TARGET_DB_PASSWORD = "SecretDemoPassword";
    process.env.TARGET_DB_SSL = "false";

    await assert.rejects(
      async () => testConnection(),
      (err) => {
        const msg = formatDatabaseError(err);
        assert.equal(msg.includes("SecretDemoPassword"), false);
        return true;
      }
    );

    await assert.rejects(async () => inspectSchema());
  } finally {
    process.env = backup;
  }
});

test("buildSchemaObjects formats columns, constraints, FKs, and indexes accurately", () => {
  const objects = buildSampleObjectsV1();
  assert.equal(objects.length, 3);

  const categories = objects.find((o) => o.object_name === "categories");
  const products = objects.find((o) => o.object_name === "products");

  // Categories has PK only — must NOT falsely mention REFERENCES.
  assert.equal(categories.definition.includes("REFERENCES"), false);
  assert.match(categories.definition, /category_id integer NOT NULL/);
  assert.match(categories.definition, /PRIMARY KEY categories_pkey \(category_id\)/);

  // Products has numeric(10,2), varchar(100), CHECK, FK, and index.
  assert.match(products.definition, /product_name character varying\(100\) NOT NULL/);
  assert.match(products.definition, /price numeric\(10,2\) NOT NULL DEFAULT 0/);
  assert.match(products.definition, /CHECK products_price_check \(price >= 0\)/);
  assert.match(products.definition, /FOREIGN KEY products_category_id_fkey \(category_id\) REFERENCES public\.categories \(category_id\)/);
  assert.match(products.definition, /CREATE UNIQUE INDEX products_pkey/);
});

test("snapshot creation, listing, loading, corrupted JSON, and empty snapshot handling", () => {
  const tempRoot = makeTempDir();
  const snapDir = path.join(tempRoot, "snapshots");

  try {
    // Reject empty inspection when saving.
    assert.throws(
      () => saveSnapshot({ database_name: "inventory_demo", objects: [] }, "Empty", snapDir),
      /No user tables were found/
    );

    const v1Objects = buildSampleObjectsV1();
    const saved1 = saveSnapshot(
      { database_name: "inventory_demo", table_count: v1Objects.length, column_count: 5, objects: v1Objects },
      "Initial Schema",
      snapDir
    );
    const saved2 = saveSnapshot(
      { database_name: "inventory_demo", table_count: v1Objects.length, column_count: 5, objects: v1Objects },
      "",
      snapDir
    );

    assert.equal(saved1.snapshot.version, 1);
    assert.equal(saved1.snapshot.name, "Initial Schema");
    assert.equal(saved2.snapshot.version, 2);
    assert.equal(saved2.snapshot.name, "Snapshot v2");

    // Add a corrupted JSON file and an invalid schema JSON file.
    fs.writeFileSync(path.join(snapDir, "corrupt.json"), "{ invalid json", "utf8");
    fs.writeFileSync(path.join(snapDir, "invalid.json"), JSON.stringify({ hello: "world" }), "utf8");

    const { snapshots, warnings } = listSnapshots(snapDir);
    assert.equal(snapshots.length, 2);
    assert.equal(warnings.length, 2);
    assert.equal(snapshots[0].version, 1);
    assert.equal(snapshots[1].version, 2);

    const loaded = loadSnapshotByVersion(1, snapDir);
    assert.equal(loaded.name, "Initial Schema");
    assert.throws(() => loadSnapshotByVersion(99, snapDir), /was not found/);
    assert.throws(() => loadSnapshotByVersion("abc", snapDir), /positive whole number/);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("compareSchemas and analyzeRisk cover ADDED, REMOVED, MODIFIED and LOW/MEDIUM/HIGH/CRITICAL", () => {
  const v1Objects = buildSampleObjectsV1();

  // Build v2:
  // - Keep categories identical
  // - Remove legacy_logs (CRITICAL)
  // - Add audit_logs without FK (LOW)
  // - Add order_notes with FK (MEDIUM)
  // - Modify products: add NOT NULL column sku without DEFAULT (HIGH)
  const categoriesV2 = v1Objects.find((o) => o.object_name === "categories");
  const productsV1 = v1Objects.find((o) => o.object_name === "products");
  const productsV2 = {
    ...productsV1,
    definition: productsV1.definition.replace(
      "CONSTRAINTS:",
      "  sku character varying(40) NOT NULL\nCONSTRAINTS:"
    )
  };

  const auditLogsV2 = {
    schema_name: "public",
    object_type: "TABLE",
    object_name: "audit_logs",
    definition: "TABLE public.audit_logs\nCOLUMNS:\n  log_id integer NOT NULL\nCONSTRAINTS:\n  PRIMARY KEY audit_logs_pkey (log_id)\nINDEXES:\n  (none)"
  };

  const orderNotesV2 = {
    schema_name: "public",
    object_type: "TABLE",
    object_name: "order_notes",
    definition:
      "TABLE public.order_notes\nCOLUMNS:\n  note_id integer NOT NULL\n  product_id integer NOT NULL\nCONSTRAINTS:\n  FOREIGN KEY order_notes_product_fkey (product_id) REFERENCES public.products (product_id)\nINDEXES:\n  (none)"
  };

  const v2Objects = [categoriesV2, productsV2, auditLogsV2, orderNotesV2];
  const changes = compareSchemas(v1Objects, v2Objects);

  assert.equal(changes.length, 4);
  const byName = new Map(changes.map((c) => [c.object_name, c]));
  assert.equal(byName.get("audit_logs").change_type, "ADDED");
  assert.equal(byName.get("order_notes").change_type, "ADDED");
  assert.equal(byName.get("legacy_logs").change_type, "REMOVED");
  assert.equal(byName.get("products").change_type, "MODIFIED");
  assert.ok(byName.get("products").old_definition);
  assert.ok(byName.get("products").new_definition);

  const analyzed = analyzeRisk(changes);
  const riskByName = new Map(analyzed.map((c) => [c.object_name, c]));

  assert.equal(riskByName.get("audit_logs").risk_level, "LOW");
  assert.equal(riskByName.get("order_notes").risk_level, "MEDIUM");
  assert.equal(riskByName.get("products").risk_level, "HIGH");
  assert.equal(riskByName.get("legacy_logs").risk_level, "CRITICAL");

  const summary = summarizeRisk(analyzed);
  assert.equal(summary.totalChanges, 4);
  assert.equal(summary.counts.LOW, 1);
  assert.equal(summary.counts.MEDIUM, 1);
  assert.equal(summary.counts.HIGH, 1);
  assert.equal(summary.counts.CRITICAL, 1);
  assert.equal(summary.averageRiskScore, Math.round((15 + 35 + 75 + 95) / 4));
});

test("analyzeRisk handles removed columns, changed column types, and never downgrades CRITICAL", () => {
  const oldObjects = [
    {
      schema_name: "public",
      object_type: "TABLE",
      object_name: "users",
      definition: "TABLE public.users\nCOLUMNS:\n  id integer NOT NULL\n  age integer NULL\nCONSTRAINTS:\n  (none)\nINDEXES:\n  (none)"
    },
    {
      schema_name: "public",
      object_type: "TABLE",
      object_name: "raw_table",
      definition: "CREATE TABLE raw_table (id INT);"
    }
  ];

  const newObjects = [
    {
      schema_name: "public",
      object_type: "TABLE",
      object_name: "users",
      definition: "TABLE public.users\nCOLUMNS:\n  id integer NOT NULL\nCONSTRAINTS:\n  UNIQUE users_id_key (id)\nINDEXES:\n  (none)"
    },
    {
      schema_name: "public",
      object_type: "TABLE",
      object_name: "raw_table",
      definition: "ALTER TABLE raw_table DROP COLUMN old_col CASCADE; ADD CONSTRAINT u UNIQUE(id);"
    }
  ];

  const changes = compareSchemas(oldObjects, newObjects);
  const analyzed = analyzeRisk(changes);
  const byName = new Map(analyzed.map((c) => [c.object_name, c]));

  // Dropping a column + adding UNIQUE must stay CRITICAL, not downgrade to HIGH.
  assert.equal(byName.get("users").risk_level, "CRITICAL");
  assert.equal(byName.get("users").risk_score, 90);

  // Raw text with DROP/CASCADE + UNIQUE must stay CRITICAL, not downgrade to HIGH.
  assert.equal(byName.get("raw_table").risk_level, "CRITICAL");
  assert.equal(byName.get("raw_table").risk_score, 95);
});

test("interactive terminal workflow handles menu choices, invalid inputs, comparison, risk analysis, and clean exit", async () => {
  const tempRoot = makeTempDir();
  const tempSnapDir = path.join(tempRoot, "snapshots");

  const v1Objects = buildSampleObjectsV1();
  const productsV1 = v1Objects.find((o) => o.object_name === "products");
  const productsV2 = {
    ...productsV1,
    definition: productsV1.definition.replace(
      "CONSTRAINTS:",
      "  sku character varying(40) NOT NULL\nCONSTRAINTS:"
    )
  };
  const v2Objects = [
    v1Objects.find((o) => o.object_name === "categories"),
    productsV2,
    {
      schema_name: "public",
      object_type: "TABLE",
      object_name: "audit_logs",
      definition: "TABLE public.audit_logs\nCOLUMNS:\n  log_id integer NOT NULL\nCONSTRAINTS:\n  (none)\nINDEXES:\n  (none)"
    }
  ];

  saveSnapshot(
    { database_name: "inventory_demo", table_count: v1Objects.length, column_count: 5, objects: v1Objects },
    "CLI Baseline",
    tempSnapDir
  );
  saveSnapshot(
    { database_name: "inventory_demo", table_count: v2Objects.length, column_count: 6, objects: v2Objects },
    "CLI Updated",
    tempSnapDir
  );

  try {
    const inputs = [
      "99", "",         // Invalid choice -> continue
      "1", "",          // Test connection (fails cleanly without PG, no password leak) -> continue
      "2", "",          // Inspect schema (fails cleanly without PG) -> continue
      "4", "",          // View saved snapshots -> continue
      "5", "1", "1", "", // Compare with identical versions -> rejected -> continue
      "5", "1", "2", "", // Compare v1 -> v2 -> continue
  "6", "1", "2", "n", "", // Risk analysis, skip AI, continue
"7"
    ].join("\n") + "\n";

    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["src/index.js"], {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          SCHEMAGUARD_SNAPSHOTS_DIR: tempSnapDir,
          TARGET_DB_HOST: "127.0.0.1",
          TARGET_DB_PORT: "59999",
          TARGET_DB_NAME: "inventory_demo",
          TARGET_DB_USER: "postgres",
          TARGET_DB_PASSWORD: "CliSecretPassword"
        }
      });

      let stdoutText = "";
      let stderrText = "";

      child.stdout.on("data", (chunk) => { stdoutText += chunk.toString(); });
      child.stderr.on("data", (chunk) => { stderrText += chunk.toString(); });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdoutText, stderrText }));

      child.stdin.write(inputs);
      child.stdin.end();
    });

    assert.equal(result.code, 0);
    assert.equal(result.stderrText, "");
    assert.equal(result.stdoutText.includes("CliSecretPassword"), false);
    assert.match(result.stdoutText, /Invalid choice/);
    assert.match(result.stdoutText, /Connection failed:/);
    assert.match(result.stdoutText, /Schema inspection failed:/);
    assert.match(result.stdoutText, /Saved Schema Snapshots:/);
    assert.match(result.stdoutText, /Please select two different snapshot versions/);
    assert.match(result.stdoutText, /Schema Comparison: v1/);
    assert.match(result.stdoutText, /Change Type: MODIFIED/);
    assert.match(result.stdoutText, /Old Definition:/);
    assert.match(result.stdoutText, /New Definition:/);
    assert.match(result.stdoutText, /Risk Analysis Report: v1/);
    assert.match(result.stdoutText, /RISK SUMMARY/);
    assert.match(result.stdoutText, /exiting SchemaGuard\. Goodbye\./i);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

function loadFreshAiExplainer(baseUrl, modelName) {
  const modulePath = require.resolve("../src/ai_explainer");
  delete require.cache[modulePath];
  process.env.OLLAMA_BASE_URL = baseUrl;
  if (modelName !== undefined) {
    process.env.OLLAMA_MODEL = modelName;
  } else {
    delete process.env.OLLAMA_MODEL;
  }
  return require("../src/ai_explainer");
}

test("explainRiskReport handles Ollama success, HTTP errors, and empty replies", async () => {
  const originalUrl = process.env.OLLAMA_BASE_URL;
  const originalModel = process.env.OLLAMA_MODEL;
  let serverMode = "ok";

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk.toString(); });
    req.on("end", () => {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/api/chat");

      const payload = JSON.parse(body);
      assert.equal(payload.model, "qwen3:4b-instruct");
      assert.equal(payload.stream, false);
      const userReport = JSON.parse(payload.messages[1].content);
      assert.equal(userReport.baseline.version, 1);
      assert.equal(userReport.target.version, 2);
      assert.equal(userReport.changes.length, 1);

      if (serverMode === "http-error") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "server failure" }));
        return;
      }

      if (serverMode === "empty") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: { content: "   " } }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: { content: "  1. Executive Summary\nSafe test output.  " } }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const { explainRiskReport } = loadFreshAiExplainer(`http://127.0.0.1:${port}/`, "qwen3:4b-instruct");
    const sampleArgs = {
      oldSnapshot: { version: 1, name: "v1", database_name: "inventory_demo" },
      newSnapshot: { version: 2, name: "v2", database_name: "inventory_demo" },
      analyzedChanges: [
        {
          schema_name: "public",
          object_type: "TABLE",
          object_name: "audit_logs",
          change_type: "ADDED",
          risk_level: "LOW",
          risk_score: 15,
          risk_reasons: ["Safe table"],
          recommended_action: "Verify naming",
          old_definition: null,
          new_definition: "TABLE public.audit_logs"
        }
      ],
      summary: { totalChanges: 1, counts: { LOW: 1, MEDIUM: 0, HIGH: 0, CRITICAL: 0 }, averageRiskScore: 15 }
    };

    const okText = await explainRiskReport(sampleArgs);
    assert.equal(okText, "1. Executive Summary\nSafe test output.");

    serverMode = "http-error";
    await assert.rejects(() => explainRiskReport(sampleArgs), /Ollama API returned HTTP 500/);

    serverMode = "empty";
    await assert.rejects(() => explainRiskReport(sampleArgs), /empty explanation/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    delete require.cache[require.resolve("../src/ai_explainer")];
    if (originalUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = originalUrl;
    if (originalModel === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = originalModel;
  }
});

test("interactive CLI handles AI explanation failure gracefully when Ollama is unreachable", async () => {
  const tempRoot = makeTempDir();
  const tempSnapDir = path.join(tempRoot, "snapshots");

  const v1Objects = buildSampleObjectsV1();
  const v2Objects = v1Objects.filter((o) => o.object_name !== "legacy_logs");

  saveSnapshot(
    { database_name: "inventory_demo", table_count: v1Objects.length, column_count: 5, objects: v1Objects },
    "CLI Baseline",
    tempSnapDir
  );
  saveSnapshot(
    { database_name: "inventory_demo", table_count: v2Objects.length, column_count: 4, objects: v2Objects },
    "CLI Removed Table",
    tempSnapDir
  );

  try {
    const inputs = ["6", "1", "2", "y", "", "7"].join("\n") + "\n";

    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["src/index.js"], {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          SCHEMAGUARD_SNAPSHOTS_DIR: tempSnapDir,
          OLLAMA_BASE_URL: "http://127.0.0.1:59998"
        }
      });

      let stdoutText = "";
      let stderrText = "";

      child.stdout.on("data", (chunk) => { stdoutText += chunk.toString(); });
      child.stderr.on("data", (chunk) => { stderrText += chunk.toString(); });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdoutText, stderrText }));

      child.stdin.write(inputs);
      child.stdin.end();
    });

    assert.equal(result.code, 0);
    assert.equal(result.stderrText, "");
    assert.match(result.stdoutText, /RISK SUMMARY/);
    assert.match(result.stdoutText, /AI explanation unavailable:/);
    assert.match(result.stdoutText, /Original SchemaGuard risk report remains available\./);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
