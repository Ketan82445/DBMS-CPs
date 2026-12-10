const { Pool } = require("pg");

// Keep track of open pools so Exit / Ctrl+C can close every active connection cleanly.
const activePools = new Set();

/**
 * Reads and validates target PostgreSQL settings from environment variables.
 * Never returns or logs the password in plain text error messages.
 */
function getDatabaseConfig() {
  const host = (process.env.TARGET_DB_HOST || "").trim();
  const database = (process.env.TARGET_DB_NAME || "").trim();
  const user = (process.env.TARGET_DB_USER || "").trim();
  const password = process.env.TARGET_DB_PASSWORD;
  const portText = (process.env.TARGET_DB_PORT || "5432").trim();
  const port = Number(portText);

  if (!host || !database || !user || password === undefined || password === "") {
    throw new Error(
      "Database configuration is incomplete. Copy .env.example to .env and set TARGET_DB_HOST, TARGET_DB_NAME, TARGET_DB_USER, and TARGET_DB_PASSWORD."
    );
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid TARGET_DB_PORT in .env. Please use a port number between 1 and 65535.");
  }

  const useSsl = (process.env.TARGET_DB_SSL || "false").trim().toLowerCase() === "true";

  return {
    host,
    port,
    database,
    user,
    password,
    ssl: useSsl ? { rejectUnauthorized: true } : false
  };
}

/**
 * Creates a short-lived, read-only-oriented PostgreSQL connection pool.
 */
function createPool() {
  const config = getDatabaseConfig();

  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl,
    max: 2,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    query_timeout: 12000,
    application_name: "SchemaGuard-read-only-inspector"
  });

  // Prevent unhandled error events if an idle PostgreSQL connection drops.
  pool.on("error", () => {});
  activePools.add(pool);

  return { pool, config };
}

/**
 * Closes a specific pool and removes it from the active pool set.
 */
async function closePool(pool) {
  if (!pool) return;
  activePools.delete(pool);
  try {
    await pool.end();
  } catch {
    // Ignore errors when shutting down an already closed pool.
  }
}

/**
 * Closes any active database pools when exiting the application.
 */
async function closeAllConnections() {
  const pools = Array.from(activePools);
  for (const pool of pools) {
    await closePool(pool);
  }
}

/**
 * Converts low-level PostgreSQL or network errors into simple, safe user messages.
 */
function formatDatabaseError(error) {
  if (!error) return "Unknown database error.";

  const code = error.code || "";
  if (code === "ECONNREFUSED") {
    return "Could not connect to PostgreSQL. Make sure the PostgreSQL server is running and TARGET_DB_HOST / TARGET_DB_PORT are correct.";
  }
  if (code === "ENOTFOUND") {
    return "Database host was not found. Check TARGET_DB_HOST in your .env file.";
  }
  if (code === "ETIMEDOUT" || code === "ECONNRESET") {
    return "Connection to PostgreSQL timed out. Check your network, host, and port settings.";
  }
  if (code === "28P01" || code === "28000") {
    return "PostgreSQL authentication failed. Check TARGET_DB_USER and TARGET_DB_PASSWORD in your .env file.";
  }
  if (code === "3D000") {
    return "Target database does not exist. Check TARGET_DB_NAME in your .env file or create the database first.";
  }
  if (code === "42501") {
    return "Permission denied while reading database metadata. Ensure the database user has read access.";
  }

  // Ensure the configured password never appears in any error message.
  let message = String(error.message || "Unexpected database error.");
  const secret = process.env.TARGET_DB_PASSWORD;
  if (secret) {
    message = message.split(secret).join("****");
  }
  return message;
}

/**
 * Tests PostgreSQL connectivity with a simple read-only query.
 */
async function testConnection() {
  const { pool, config } = createPool();
  try {
    const result = await pool.query(
      "SELECT current_database() AS database_name, current_user AS db_user, version() AS server_version, NOW() AS server_time"
    );
    const row = result.rows[0];
    return {
      host: config.host,
      port: config.port,
      databaseName: row.database_name,
      user: row.db_user,
      sslEnabled: Boolean(config.ssl),
      serverVersion: row.server_version,
      serverTime: row.server_time
    };
  } finally {
    await closePool(pool);
  }
}

/**
 * Formats one column row into a readable schema line.
 */
function formatColumnLine(column) {
  let typeText = column.data_type;

  if (column.character_maximum_length) {
    typeText = `${column.data_type}(${column.character_maximum_length})`;
  } else if (
    (column.data_type === "numeric" || column.data_type === "decimal") &&
    column.numeric_precision !== null &&
    column.numeric_precision !== undefined
  ) {
    const scalePart =
      column.numeric_scale !== null && column.numeric_scale !== undefined
        ? `,${column.numeric_scale}`
        : "";
    typeText = `${column.data_type}(${column.numeric_precision}${scalePart})`;
  }

  const nullText = column.is_nullable === "NO" ? "NOT NULL" : "NULL";
  const defaultText =
    column.column_default !== null && column.column_default !== undefined
      ? ` DEFAULT ${column.column_default}`
      : "";

  return `  ${column.column_name} ${typeText} ${nullText}${defaultText}`;
}

/**
 * Formats one constraint row (PK, UNIQUE, CHECK, or FOREIGN KEY) into a readable line.
 */
function formatConstraintLine(constraint) {
  if (constraint.constraint_type === "CHECK") {
    const clause = constraint.check_clause ? ` ${constraint.check_clause}` : "";
    return `  CHECK ${constraint.constraint_name}${clause}`;
  }

  if (constraint.constraint_type === "FOREIGN KEY") {
    return (
      `  FOREIGN KEY ${constraint.constraint_name} (${constraint.columns || ""}) ` +
      `REFERENCES ${constraint.foreign_table_schema}.${constraint.foreign_table_name} (${constraint.foreign_columns || ""})`
    );
  }

  return `  ${constraint.constraint_type} ${constraint.constraint_name} (${constraint.columns || ""})`;
}

/**
 * Builds a readable multi-line table definition string from collected metadata.
 */
function buildTableDefinition(table) {
  const columnLines = table.columns.length
    ? table.columns.map(formatColumnLine)
    : ["  (none)"];

  const constraintLines = table.constraints.length
    ? table.constraints.map(formatConstraintLine)
    : ["  (none)"];

  const indexLines = table.indexes.length
    ? table.indexes.map((index) => `  ${index.index_definition}`)
    : ["  (none)"];

  return [
    `TABLE ${table.schema_name}.${table.object_name}`,
    "COLUMNS:",
    ...columnLines,
    "CONSTRAINTS:",
    ...constraintLines,
    "INDEXES:",
    ...indexLines
  ].join("\n");
}

/**
 * Combines table, column, constraint, foreign key, and index rows into table objects.
 */
function buildSchemaObjects(tableRows, columnRows, constraintRows, foreignKeyRows, indexRows) {
  const tableMap = new Map();

  for (const row of tableRows) {
    const key = `${row.table_schema}.${row.table_name}`;
    tableMap.set(key, {
      schema_name: row.table_schema,
      object_name: row.table_name,
      object_type: "TABLE",
      columns: [],
      constraints: [],
      indexes: []
    });
  }

  for (const column of columnRows) {
    const table = tableMap.get(`${column.table_schema}.${column.table_name}`);
    if (table) table.columns.push(column);
  }

  for (const constraint of constraintRows) {
    const table = tableMap.get(`${constraint.table_schema}.${constraint.table_name}`);
    if (table) table.constraints.push(constraint);
  }

  for (const fk of foreignKeyRows) {
    const table = tableMap.get(`${fk.table_schema}.${fk.table_name}`);
    if (table) {
      table.constraints.push({
        ...fk,
        constraint_type: "FOREIGN KEY"
      });
    }
  }

  for (const index of indexRows) {
    const table = tableMap.get(`${index.table_schema}.${index.table_name}`);
    if (table) table.indexes.push(index);
  }

  const objects = [];
  for (const table of tableMap.values()) {
    objects.push({
      schema_name: table.schema_name,
      object_type: "TABLE",
      object_name: table.object_name,
      definition: buildTableDefinition(table)
    });
  }

  return objects;
}

/**
 * Inspects the target PostgreSQL database using read-only catalog queries only.
 * Never executes DDL or DML statements against the target database.
 */
async function inspectSchema() {
  const { pool, config } = createPool();
  try {
    const tableResult = await pool.query(`
      SELECT table_schema, table_name
      FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
        AND table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema, table_name
    `);

    const columnResult = await pool.query(`
      SELECT table_schema, table_name, column_name, ordinal_position,
             data_type, character_maximum_length, numeric_precision,
             numeric_scale, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema, table_name, ordinal_position
    `);

    const constraintResult = await pool.query(`
      SELECT tc.table_schema, tc.table_name, tc.constraint_name, tc.constraint_type,
             string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS columns,
             cc.check_clause
      FROM information_schema.table_constraints tc
      LEFT JOIN information_schema.key_column_usage kcu
        ON tc.constraint_schema = kcu.constraint_schema
       AND tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
       AND tc.table_name = kcu.table_name
      LEFT JOIN information_schema.check_constraints cc
        ON tc.constraint_schema = cc.constraint_schema
       AND tc.constraint_name = cc.constraint_name
       AND tc.constraint_type = 'CHECK'
      WHERE tc.table_schema NOT IN ('pg_catalog', 'information_schema')
        AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE', 'CHECK')
      GROUP BY tc.table_schema, tc.table_name, tc.constraint_name, tc.constraint_type, cc.check_clause
      ORDER BY tc.table_schema, tc.table_name, tc.constraint_name
    `);

    const foreignKeyResult = await pool.query(`
      SELECT tc.table_schema, tc.table_name, tc.constraint_name,
             string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS columns,
             ref_kcu.table_schema AS foreign_table_schema,
             ref_kcu.table_name AS foreign_table_name,
             string_agg(ref_kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS foreign_columns
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_schema = kcu.constraint_schema
       AND tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
       AND tc.table_name = kcu.table_name
      JOIN information_schema.referential_constraints rc
        ON tc.constraint_schema = rc.constraint_schema
       AND tc.constraint_name = rc.constraint_name
      JOIN information_schema.key_column_usage ref_kcu
        ON rc.unique_constraint_schema = ref_kcu.constraint_schema
       AND rc.unique_constraint_name = ref_kcu.constraint_name
       AND kcu.position_in_unique_constraint = ref_kcu.ordinal_position
      WHERE tc.table_schema NOT IN ('pg_catalog', 'information_schema')
        AND tc.constraint_type = 'FOREIGN KEY'
      GROUP BY tc.table_schema, tc.table_name, tc.constraint_name,
               ref_kcu.table_schema, ref_kcu.table_name
      ORDER BY tc.table_schema, tc.table_name, tc.constraint_name
    `);

    const indexResult = await pool.query(`
      SELECT schemaname AS table_schema, tablename AS table_name,
             indexname AS index_name, indexdef AS index_definition
      FROM pg_indexes
      WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      ORDER BY schemaname, tablename, indexname
    `);

    const objects = buildSchemaObjects(
      tableResult.rows,
      columnResult.rows,
      constraintResult.rows,
      foreignKeyResult.rows,
      indexResult.rows
    );

    const tableNames = new Set(tableResult.rows.map((t) => `${t.table_schema}.${t.table_name}`));
    const userColumnCount = columnResult.rows.filter((c) =>
      tableNames.has(`${c.table_schema}.${c.table_name}`)
    ).length;

    return {
      database_name: config.database,
      inspected_at: new Date().toISOString(),
      table_count: objects.length,
      column_count: userColumnCount,
      objects
    };
  } finally {
    await closePool(pool);
  }
}

/**
 * Prints the inspected database schema clearly to the terminal.
 */
function displaySchemaInspection(inspection) {
  console.log(`\nDatabase: ${inspection.database_name}`);
  console.log(`Tables found: ${inspection.table_count}`);
  console.log(`Columns found: ${inspection.column_count}`);

  if (inspection.objects.length === 0) {
    console.log("\nNo user tables found in this database.");
    return;
  }

  for (const obj of inspection.objects) {
    console.log("\n----------------------------------------");
    console.log(obj.definition);
  }
  console.log("----------------------------------------");
}

module.exports = {
  getDatabaseConfig,
  testConnection,
  inspectSchema,
  buildSchemaObjects,
  buildTableDefinition,
  displaySchemaInspection,
  formatDatabaseError,
  closeAllConnections
};
