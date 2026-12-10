const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

const projectEnvPath = path.join(__dirname, "..", ".env");
if (fs.existsSync(projectEnvPath)) {
  dotenv.config({ path: projectEnvPath });
} else {
  dotenv.config();
}

const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");

const {
  testConnection,
  inspectSchema,
  displaySchemaInspection,
  formatDatabaseError,
  closeAllConnections
} = require("./database");

const {
  listSnapshots,
  saveSnapshot,
  loadSnapshotByVersion,
  displaySnapshotHistory,
  formatTimestamp
} = require("./snapshot");

const {
  compareSchemas,
  analyzeRisk,
  summarizeRisk,
  displayComparisonResults,
  displayRiskAnalysis
} = require("./analysis");
const {
  explainRiskReport
} = require("./ai_explainer");
/**
 * Displays the main SchemaGuard terminal menu.
 */
function printMenu() {
  console.log("\n========================================");
  console.log("           SCHEMAGUARD");
  console.log("    Database Schema Risk Analyzer");
  console.log("========================================");
  console.log("\n1. Test Database Connection");
  console.log("\n2. Inspect Database Schema");
  console.log("\n3. Capture New Schema Snapshot");
  console.log("\n4. View Saved Snapshots");
  console.log("\n5. Compare Two Schema Snapshots");
  console.log("\n6. Perform Risk Analysis");
  console.log("\n7. Exit");
}

/**
 * Safely prompts the user and returns null if stdin is closed (EOF).
 * Uses the readline async iterator so both interactive typing and piped multi-line input work reliably.
 */
async function ask(lineIterator, promptText) {
  stdout.write(promptText);
  try {
    const next = await lineIterator.next();
    if (next.done) return null;
    return next.value;
  } catch (error) {
    if (error && (error.code === "ERR_USE_AFTER_CLOSE" || error.name === "AbortError")) {
      return null;
    }
    throw error;
  }
}

/**
 * Prompts the user to pick two different saved snapshots for comparison or risk analysis.
 */
async function selectTwoSnapshots(lineIterator) {
  const { snapshots, warnings } = listSnapshots();
  for (const warning of warnings) {
    console.log(`Warning: ${warning}`);
  }

  if (snapshots.length < 2) {
    console.log(
      `\nAt least 2 saved snapshots are required (currently ${snapshots.length}). Use option 3 to capture snapshots first.`
    );
    return null;
  }

  displaySnapshotHistory(snapshots, []);

  const oldInput = await ask(lineIterator, "\nEnter older (baseline) snapshot version: ");
  if (oldInput === null) return null;

  const oldVersion = Number(oldInput.trim());
  if (!Number.isInteger(oldVersion) || oldVersion < 1) {
    console.log("Invalid baseline version number. Please enter a positive whole number.");
    return null;
  }

  const newInput = await ask(lineIterator, "Enter newer (target) snapshot version: ");
  if (newInput === null) return null;

  const newVersion = Number(newInput.trim());
  if (!Number.isInteger(newVersion) || newVersion < 1) {
    console.log("Invalid target version number. Please enter a positive whole number.");
    return null;
  }

  if (oldVersion === newVersion) {
    console.log("Please select two different snapshot versions.");
    return null;
  }

  try {
    const oldSnapshot = loadSnapshotByVersion(oldVersion);
    const newSnapshot = loadSnapshotByVersion(newVersion);

    if (oldSnapshot.objects.length === 0 || newSnapshot.objects.length === 0) {
      console.log("Note: One or both selected snapshots contain 0 tables.");
    }

    return { oldSnapshot, newSnapshot };
  } catch (error) {
    console.log(`Snapshot selection error: ${error.message}`);
    return null;
  }
}

/**
 * Option 1: Tests PostgreSQL connection without showing the password.
 */
async function handleTestConnection() {
  console.log("\nTesting PostgreSQL connection...");
  try {
    const info = await testConnection();
    console.log("\nConnection successful!");
    console.log(`Host         : ${info.host}:${info.port}`);
    console.log(`Database     : ${info.databaseName}`);
    console.log(`User         : ${info.user}`);
    console.log(`SSL Enabled  : ${info.sslEnabled ? "Yes" : "No"}`);
    console.log(`Server Time  : ${formatTimestamp(info.serverTime)}`);
    console.log(`PostgreSQL   : ${String(info.serverVersion).split(",")[0]}`);
  } catch (error) {
    console.log(`\nConnection failed: ${formatDatabaseError(error)}`);
  }
}

/**
 * Option 2: Inspects the live target database and displays tables and details.
 */
async function handleInspectSchema() {
  console.log("\nInspecting target database schema (read-only)...");
  try {
    const inspection = await inspectSchema();
    displaySchemaInspection(inspection);
  } catch (error) {
    console.log(`\nSchema inspection failed: ${formatDatabaseError(error)}`);
  }
}

/**
 * Option 3: Captures current schema and saves a sequential JSON snapshot.
 */
async function handleCaptureSnapshot(lineIterator) {
  console.log("\nInspecting target database schema (read-only)...");
  let inspection;
  try {
    inspection = await inspectSchema();
  } catch (error) {
    console.log(`\nCould not inspect database: ${formatDatabaseError(error)}`);
    return;
  }

  if (inspection.objects.length === 0) {
    console.log("\nNo user tables were found in the target database. Snapshot was not created.");
    return;
  }

  const nameInput = await ask(lineIterator, "Enter a snapshot name (or press Enter for default): ");
  if (nameInput === null) return;

  try {
    const saved = saveSnapshot(inspection, nameInput);
    console.log("\nSnapshot saved successfully!");
    console.log(`Version    : ${saved.snapshot.version}`);
    console.log(`Name       : ${saved.snapshot.name}`);
    console.log(`Captured   : ${formatTimestamp(saved.snapshot.captured_at)}`);
    console.log(`Tables     : ${saved.snapshot.table_count}`);
    console.log(`Columns    : ${saved.snapshot.column_count}`);
    console.log(`File       : ${path.join("snapshots", saved.fileName)}`);
  } catch (error) {
    console.log(`\nFailed to save snapshot: ${error.message}`);
  }
}

/**
 * Option 4: Lists all saved JSON snapshots in the terminal.
 */
function handleViewSnapshots() {
  try {
    const { snapshots, warnings } = listSnapshots();
    displaySnapshotHistory(snapshots, warnings);
  } catch (error) {
    console.log(`\nCould not load snapshots: ${error.message}`);
  }
}

/**
 * Option 5: Compares two selected snapshots and displays added/removed/modified objects.
 */
async function handleCompareSnapshots(lineIterator) {
  const pair = await selectTwoSnapshots(lineIterator);
  if (!pair) return;

  const changes = compareSchemas(pair.oldSnapshot.objects, pair.newSnapshot.objects);
  displayComparisonResults(pair.oldSnapshot, pair.newSnapshot, changes);
}

/**
 * Option 6: Compares two snapshots and runs rule-based risk analysis.
 */

/**
 * Option 6: Performs rule-based risk analysis
 * and optionally generates a local AI explanation.
 */
async function handleRiskAnalysis(lineIterator) {

  // STEP 1: Select two snapshots
  const pair = await selectTwoSnapshots(lineIterator);

  if (!pair) return;

  // STEP 2: Existing schema comparison
  const changes = compareSchemas(
    pair.oldSnapshot.objects,
    pair.newSnapshot.objects
  );

  // STEP 3: Existing deterministic risk analysis
  const analyzedChanges = analyzeRisk(changes);

  const summary = summarizeRisk(analyzedChanges);

  // STEP 4: Display original risk report
  displayRiskAnalysis(
    pair.oldSnapshot,
    pair.newSnapshot,
    analyzedChanges,
    summary
  );

  // Stop here if no changes were detected
  if (analyzedChanges.length === 0) return;

  // STEP 5: Ask whether AI explanation is required
  const choice = await ask(
    lineIterator,
    "\nGenerate AI explanation using local Qwen? (y/n): "
  );

  if (choice === null) return;

  if (!["y", "yes"].includes(
    choice.trim().toLowerCase()
  )) {
    console.log("\nAI explanation skipped.");
    return;
  }

  // STEP 6: Generate AI explanation
  console.log("\n========================================");
  console.log("       SCHEMAGUARD AI ANALYSIS");
  console.log("========================================");

  console.log("Model: " +
    (process.env.OLLAMA_MODEL || "qwen3:4b-instruct")
  );

  console.log("Processing through local Ollama...\n");

  try {

    const explanation = await explainRiskReport({
      oldSnapshot: pair.oldSnapshot,
      newSnapshot: pair.newSnapshot,
      analyzedChanges,
      summary
    });

    console.log("\n========== AI EXPLANATION ==========\n");

    console.log(explanation);

    console.log("\n========================================");
    console.log("       END OF AI ANALYSIS");
    console.log("========================================");

  } catch (error) {

    console.log("\nAI explanation unavailable:");
    console.log(error.message);

    console.log(
      "\nOriginal SchemaGuard risk report remains available."
    );
  }
}

/**
 * Starts the interactive terminal menu loop.
 */
async function main() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const lineIterator = rl[Symbol.asyncIterator]();
  let running = true;
  let isShuttingDown = false;

  async function handleSigint() {
    if (isShuttingDown) return;
    isShuttingDown = true;
    running = false;
    console.log("\n\nInterrupted. Closing database connections...");
    await closeAllConnections();
    rl.close();
    process.exit(0);
  }

  rl.on("SIGINT", handleSigint);
  process.on("SIGINT", handleSigint);

  try {
    while (running) {
      printMenu();
      const rawChoice = await ask(lineIterator, "\nEnter your choice: ");
      if (rawChoice === null) {
        break;
      }

      const choice = rawChoice.trim();

      try {
        if (choice === "1") {
          await handleTestConnection();
        } else if (choice === "2") {
          await handleInspectSchema();
        } else if (choice === "3") {
          await handleCaptureSnapshot(lineIterator);
        } else if (choice === "4") {
          handleViewSnapshots();
        } else if (choice === "5") {
          await handleCompareSnapshots(lineIterator);
        } else if (choice === "6") {
          await handleRiskAnalysis(lineIterator);
        } else if (choice === "7") {
          console.log("\nClosing active connections and exiting SchemaGuard. Goodbye.");
          running = false;
          continue;
        } else {
          console.log("\nInvalid choice. Please enter a number from 1 to 7.");
        }
      } catch (error) {
        console.log(`\nAn unexpected error occurred: ${error.message || "Unknown error."}`);
      }

      const pause = await ask(lineIterator, "\nPress Enter to continue...");
      if (pause === null) {
        break;
      }
    }
  } finally {
    await closeAllConnections();
    rl.close();
  }
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(`Fatal error: ${error.message || "Application stopped unexpectedly."}`);
    await closeAllConnections();
    process.exit(1);
  });
}

module.exports = { printMenu, main };
