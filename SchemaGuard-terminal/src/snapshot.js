const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_SNAPSHOTS_DIR = process.env.SCHEMAGUARD_SNAPSHOTS_DIR
  ? path.resolve(process.env.SCHEMAGUARD_SNAPSHOTS_DIR)
  : path.join(__dirname, "..", "snapshots");

/**
 * Creates the snapshots folder if it does not already exist.
 */
function ensureSnapshotsDir(snapshotsDir = DEFAULT_SNAPSHOTS_DIR) {
  fs.mkdirSync(snapshotsDir, { recursive: true });
}

/**
 * Formats an ISO timestamp into a readable local date/time string.
 */
function formatTimestamp(isoString) {
  if (!isoString) return "Unknown";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);
  return date.toLocaleString();
}

/**
 * Validates that a parsed JSON object matches the expected snapshot shape.
 */
function isValidSnapshot(data) {
  return (
    data !== null &&
    typeof data === "object" &&
    Number.isInteger(data.version) &&
    data.version >= 1 &&
    Array.isArray(data.objects)
  );
}

/**
 * Reads all valid snapshot JSON files from the snapshots folder.
 * Corrupted or invalid JSON files are reported as warnings instead of crashing.
 */
function listSnapshots(snapshotsDir = DEFAULT_SNAPSHOTS_DIR) {
  ensureSnapshotsDir(snapshotsDir);

  const entries = fs.readdirSync(snapshotsDir, { withFileTypes: true });
  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  const snapshots = [];
  const warnings = [];

  for (const fileName of jsonFiles) {
    const filePath = path.join(snapshotsDir, fileName);
    try {
      const rawText = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(rawText);

      if (!isValidSnapshot(parsed)) {
        warnings.push(`Skipped "${fileName}": missing valid "version" or "objects" array.`);
        continue;
      }

      snapshots.push({
        version: parsed.version,
        name: parsed.name || `Snapshot v${parsed.version}`,
        captured_at: parsed.captured_at || "",
        database_name: parsed.database_name || "unknown",
        table_count: Number.isInteger(parsed.table_count) ? parsed.table_count : parsed.objects.length,
        column_count: Number.isInteger(parsed.column_count) ? parsed.column_count : 0,
        objects: parsed.objects,
        fileName,
        filePath
      });
    } catch (error) {
      warnings.push(`Skipped "${fileName}": could not read JSON (${error.message}).`);
    }
  }

  snapshots.sort((a, b) => a.version - b.version);
  return { snapshots, warnings };
}

/**
 * Computes the next sequential version number from saved snapshots.
 */
function getNextVersion(snapshots) {
  let maxVersion = 0;
  for (const snapshot of snapshots) {
    if (snapshot.version > maxVersion) {
      maxVersion = snapshot.version;
    }
  }
  return maxVersion + 1;
}

/**
 * Saves an inspected schema as a versioned JSON file in snapshots/.
 */
function saveSnapshot(inspection, snapshotName = "", snapshotsDir = DEFAULT_SNAPSHOTS_DIR) {
  if (!inspection || !Array.isArray(inspection.objects)) {
    throw new Error("Invalid inspection result. Cannot save snapshot.");
  }

  if (inspection.objects.length === 0) {
    throw new Error("No user tables were found in the target database, so no snapshot was saved.");
  }

  ensureSnapshotsDir(snapshotsDir);
  const { snapshots } = listSnapshots(snapshotsDir);
  const version = getNextVersion(snapshots);

  const trimmedName = String(snapshotName || "").trim().slice(0, 100);
  const finalName = trimmedName || `Snapshot v${version}`;

  const snapshot = {
    version,
    name: finalName,
    captured_at: inspection.inspected_at || new Date().toISOString(),
    database_name: inspection.database_name || "unknown",
    table_count: inspection.table_count ?? inspection.objects.length,
    column_count: inspection.column_count ?? 0,
    objects: inspection.objects
  };

  const fileName = `snapshot_v${version}.json`;
  const filePath = path.join(snapshotsDir, fileName);
  fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), "utf8");

  return {
    snapshot,
    fileName,
    filePath
  };
}

/**
 * Loads one saved snapshot by its version number.
 */
function loadSnapshotByVersion(versionNumber, snapshotsDir = DEFAULT_SNAPSHOTS_DIR) {
  const version = Number(versionNumber);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error("Snapshot version must be a positive whole number.");
  }

  const { snapshots } = listSnapshots(snapshotsDir);
  const match = snapshots.find((item) => item.version === version);
  if (!match) {
    throw new Error(`Snapshot version ${version} was not found.`);
  }

  return match;
}

/**
 * Displays all saved snapshots in the terminal.
 */
function displaySnapshotHistory(snapshots, warnings = []) {
  for (const warning of warnings) {
    console.log(`Warning: ${warning}`);
  }

  if (snapshots.length === 0) {
    console.log("\nNo snapshots found in snapshots/. Capture a snapshot using option 3 first.");
    return;
  }

  console.log("\nSaved Schema Snapshots:");
  console.log("------------------------------------------------------------");
  for (const snapshot of snapshots) {
    const emptyNote = snapshot.objects.length === 0 ? " [EMPTY]" : "";
    console.log(
      `Version ${snapshot.version} | Name: ${snapshot.name} | ` +
      `Captured: ${formatTimestamp(snapshot.captured_at)} | ` +
      `Tables: ${snapshot.table_count}${emptyNote} | File: ${snapshot.fileName}`
    );
  }
  console.log("------------------------------------------------------------");
}

module.exports = {
  DEFAULT_SNAPSHOTS_DIR,
  ensureSnapshotsDir,
  listSnapshots,
  getNextVersion,
  saveSnapshot,
  loadSnapshotByVersion,
  displaySnapshotHistory,
  formatTimestamp
};
