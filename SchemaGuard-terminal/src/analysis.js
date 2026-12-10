const RISK_RANK = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

/**
 * Builds a unique Map key for a schema object at table-level granularity.
 */
function objectKey(schemaObject) {
  const schemaName = schemaObject.schema_name || "public";
  return `${schemaName}.${schemaObject.object_type}.${schemaObject.object_name}`;
}

/**
 * Compares two arrays of schema objects using JavaScript Maps.
 * Detects REMOVED, MODIFIED, and ADDED objects.
 */
function compareSchemas(oldObjects = [], newObjects = []) {
  const oldMap = new Map(oldObjects.map((obj) => [objectKey(obj), obj]));
  const newMap = new Map(newObjects.map((obj) => [objectKey(obj), obj]));
  const changes = [];

  for (const [key, oldObj] of oldMap) {
    if (!newMap.has(key)) {
      changes.push({
        change_type: "REMOVED",
        schema_name: oldObj.schema_name || "public",
        object_type: oldObj.object_type,
        object_name: oldObj.object_name,
        old_definition: oldObj.definition || "",
        new_definition: null
      });
      continue;
    }

    const newObj = newMap.get(key);
    const oldDef = oldObj.definition || "";
    const newDef = newObj.definition || "";

    if (oldDef !== newDef) {
      changes.push({
        change_type: "MODIFIED",
        schema_name: newObj.schema_name || "public",
        object_type: newObj.object_type,
        object_name: newObj.object_name,
        old_definition: oldDef,
        new_definition: newDef
      });
    }
  }

  for (const [key, newObj] of newMap) {
    if (!oldMap.has(key)) {
      changes.push({
        change_type: "ADDED",
        schema_name: newObj.schema_name || "public",
        object_type: newObj.object_type,
        object_name: newObj.object_name,
        old_definition: null,
        new_definition: newObj.definition || ""
      });
    }
  }

  return changes.sort((a, b) =>
    `${a.change_type}:${a.schema_name}.${a.object_name}`.localeCompare(
      `${b.change_type}:${b.schema_name}.${b.object_name}`
    )
  );
}

/**
 * Only raises risk level and score, preventing higher risks from being overwritten.
 */
function escalateRisk(state, level, score, reason) {
  if (RISK_RANK[level] > RISK_RANK[state.riskLevel]) {
    state.riskLevel = level;
  }
  state.score = Math.max(state.score, score);
  if (reason && !state.reasons.includes(reason)) {
    state.reasons.push(reason);
  }
}

/**
 * Extracts a stable constraint identifier ("TYPE constraint_name") from a line.
 */
function extractConstraintKey(line) {
  const prefixes = ["PRIMARY KEY", "FOREIGN KEY", "UNIQUE", "CHECK"];
  for (const prefix of prefixes) {
    if (line.startsWith(`${prefix} `)) {
      const rest = line.slice(prefix.length + 1).trim();
      const name = rest.split(/\s+/)[0] || rest;
      return `${prefix} ${name}`;
    }
  }
  return line;
}

/**
 * Extracts the index name from a PostgreSQL CREATE INDEX definition.
 */
function extractIndexKey(line) {
  const match = line.match(/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(\S+)\s+ON\s+/i);
  return match ? match[1] : line;
}

/**
 * Parses a structured table definition produced by database.js into Maps.
 */
function parseTableDefinition(definition) {
  const columns = new Map();
  const constraints = new Map();
  const indexes = new Map();
  let section = null;
  let hasSections = false;

  const lines = String(definition || "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === "(none)") continue;

    if (line === "COLUMNS:") {
      section = "COLUMNS";
      hasSections = true;
      continue;
    }
    if (line === "CONSTRAINTS:") {
      section = "CONSTRAINTS";
      hasSections = true;
      continue;
    }
    if (line === "INDEXES:") {
      section = "INDEXES";
      hasSections = true;
      continue;
    }

    if (section === "COLUMNS") {
      const colName = line.split(/\s+/)[0];
      if (colName) columns.set(colName, line);
    } else if (section === "CONSTRAINTS") {
      constraints.set(extractConstraintKey(line), line);
    } else if (section === "INDEXES") {
      indexes.set(extractIndexKey(line), line);
    }
  }

  return { isStructured: hasSections, columns, constraints, indexes };
}

/**
 * Extracts data type, nullability, and default presence from a formatted column line.
 */
function parseColumnDetails(columnLine) {
  const firstSpace = columnLine.indexOf(" ");
  const withoutName = firstSpace >= 0 ? columnLine.slice(firstSpace + 1).trim() : columnLine;
  const dataType = withoutName.replace(/\s+(?:NOT NULL|NULL)(?:\s+DEFAULT\s+[\s\S]*)?$/i, "").trim();

  return {
    dataType,
    hasNotNull: /\bNOT NULL\b/i.test(columnLine),
    hasDefault: /\bDEFAULT\b/i.test(columnLine)
  };
}

/**
 * Analyzes differences inside a structured MODIFIED table definition.
 */
function analyzeStructuredTableChange(oldParsed, newParsed, state) {
  for (const [colName, oldLine] of oldParsed.columns) {
    if (!newParsed.columns.has(colName)) {
      escalateRisk(
        state,
        "CRITICAL",
        90,
        `Column "${colName}" was removed; existing queries may fail and column data will be lost.`
      );
      continue;
    }

    const newLine = newParsed.columns.get(colName);
    if (oldLine !== newLine) {
      const oldCol = parseColumnDetails(oldLine);
      const newCol = parseColumnDetails(newLine);

      if (oldCol.dataType !== newCol.dataType) {
        escalateRisk(
          state,
          "HIGH",
          75,
          `Column "${colName}" changed data type from "${oldCol.dataType}" to "${newCol.dataType}".`
        );
      } else if (!oldCol.hasNotNull && newCol.hasNotNull && !newCol.hasDefault) {
        escalateRisk(
          state,
          "HIGH",
          75,
          `Column "${colName}" became NOT NULL without a DEFAULT; existing NULL rows will cause failure.`
        );
      } else {
        escalateRisk(
          state,
          "MEDIUM",
          40,
          `Column "${colName}" nullability or default value changed.`
        );
      }
    }
  }

  for (const [colName, newLine] of newParsed.columns) {
    if (!oldParsed.columns.has(colName)) {
      const newCol = parseColumnDetails(newLine);
      if (newCol.hasNotNull && !newCol.hasDefault) {
        escalateRisk(
          state,
          "HIGH",
          75,
          `New column "${colName}" is NOT NULL without a DEFAULT; populated tables need a default or backfill.`
        );
      } else {
        escalateRisk(
          state,
          "LOW",
          20,
          `New column "${colName}" was added as nullable or with a DEFAULT value.`
        );
      }
    }
  }

  for (const [key, oldLine] of oldParsed.constraints) {
    if (!newParsed.constraints.has(key)) {
      escalateRisk(
        state,
        "MEDIUM",
        50,
        `Constraint "${key}" was removed; data integrity rules changed.`
      );
    } else if (newParsed.constraints.get(key) !== oldLine) {
      escalateRisk(
        state,
        "HIGH",
        70,
        `Constraint "${key}" definition changed; validate existing table rows.`
      );
    }
  }

  for (const [key] of newParsed.constraints) {
    if (!oldParsed.constraints.has(key)) {
      if (key.startsWith("PRIMARY KEY ")) {
        escalateRisk(state, "HIGH", 75, `Added ${key}; fails if duplicate or NULL values exist.`);
      } else if (key.startsWith("FOREIGN KEY ")) {
        escalateRisk(state, "HIGH", 75, `Added ${key}; fails if existing rows violate referential integrity.`);
      } else if (key.startsWith("UNIQUE ")) {
        escalateRisk(state, "HIGH", 70, `Added ${key}; fails if duplicate values already exist.`);
      } else {
        escalateRisk(state, "HIGH", 70, `Added ${key}; fails if existing rows violate the check condition.`);
      }
    }
  }

  for (const [indexName, oldLine] of oldParsed.indexes) {
    if (!newParsed.indexes.has(indexName)) {
      escalateRisk(
        state,
        "MEDIUM",
        40,
        `Index "${indexName}" was removed; query performance may degrade.`
      );
    } else if (newParsed.indexes.get(indexName) !== oldLine) {
      escalateRisk(state, "MEDIUM", 45, `Index "${indexName}" definition changed.`);
    }
  }

  for (const [indexName, newLine] of newParsed.indexes) {
    if (!oldParsed.indexes.has(indexName)) {
      if (/^CREATE\s+UNIQUE\s+INDEX\b/i.test(newLine)) {
        escalateRisk(
          state,
          "HIGH",
          70,
          `Added UNIQUE index "${indexName}"; fails if duplicate values already exist.`
        );
      } else {
        escalateRisk(
          state,
          "LOW",
          20,
          `Added index "${indexName}"; improves reads, verify lock impact on large tables.`
        );
      }
    }
  }

  if (state.reasons.length === 0) {
    escalateRisk(
      state,
      "MEDIUM",
      45,
      "Table definition changed; review old and new definitions before release."
    );
  }
}

/**
 * Fallback keyword-based analysis when definitions are raw text instead of structured sections.
 */
function analyzeRawModifiedDefinition(oldDefinition, newDefinition, state) {
  const oldUpper = oldDefinition.toUpperCase();
  const newUpper = newDefinition.toUpperCase();

  escalateRisk(
    state,
    "MEDIUM",
    45,
    "An existing schema definition changed; dependent queries and application assumptions may be affected."
  );

  if (/\bDROP\b|\bCASCADE\b/.test(newUpper)) {
    escalateRisk(
      state,
      "CRITICAL",
      95,
      "The definition contains DROP or CASCADE, which may remove data or dependent objects."
    );
  }
  if (/\bALTER\b[\s\S]*\bTYPE\b|\bTYPE\b[\s\S]*\bUSING\b/.test(newUpper)) {
    escalateRisk(
      state,
      "HIGH",
      75,
      "Data-type changes can fail conversion or affect indexes, constraints, and queries."
    );
  }
  if (/\bNOT NULL\b/.test(newUpper) && !/\bNOT NULL\b/.test(oldUpper) && !/\bDEFAULT\b/.test(newUpper)) {
    escalateRisk(
      state,
      "HIGH",
      75,
      "Adding NOT NULL without a default or backfill can fail when existing rows contain NULL."
    );
  }
  if (/\bPRIMARY KEY\b/.test(newUpper) && !/\bPRIMARY KEY\b/.test(oldUpper)) {
    escalateRisk(
      state,
      "HIGH",
      75,
      "Adding a primary key can fail if data contains duplicate or NULL key values."
    );
  }
  if (/\bREFERENCES\b/.test(newUpper) && !/\bREFERENCES\b/.test(oldUpper)) {
    escalateRisk(
      state,
      "HIGH",
      75,
      "A new foreign key can fail if existing rows violate referential integrity."
    );
  }
  if (/\bUNIQUE\b/.test(newUpper) && !/\bUNIQUE\b/.test(oldUpper)) {
    escalateRisk(
      state,
      "HIGH",
      70,
      "Adding uniqueness can fail if duplicate values already exist."
    );
  }
}

/**
 * Returns a plain-English recommended action for a risk level and change type.
 */
function getRecommendation(level, changeType) {
  if (level === "CRITICAL") {
    return "Block automatic rollout; back up data, check dependent objects, and test in a staging database.";
  }
  if (level === "HIGH") {
    return "Require manual review, validate existing data, and prepare a rollback plan before deployment.";
  }
  if (level === "MEDIUM") {
    return "Review affected application queries and constraints and test against sample data.";
  }
  if (changeType === "ADDED") {
    return "Verify naming, constraints, and indexes before release.";
  }
  return "Include this change in standard regression testing.";
}

/**
 * Runs deterministic rule-based risk analysis on a list of detected schema changes.
 */
function analyzeRisk(changes = []) {
  return changes.map((change) => {
    const state = {
      riskLevel: "LOW",
      score: 15,
      reasons: []
    };

    const oldDefinition = change.old_definition || "";
    const newDefinition = change.new_definition || "";

    if (change.change_type === "REMOVED") {
      escalateRisk(
        state,
        "CRITICAL",
        95,
        "Removing an existing schema object can break dependent objects or application queries and may cause data loss."
      );
    } else if (change.change_type === "ADDED") {
      const newUpper = newDefinition.toUpperCase();
      escalateRisk(
        state,
        "LOW",
        15,
        "A new schema object is being introduced; validate its constraints and dependencies."
      );
      if (/\bFOREIGN KEY\b|\bREFERENCES\b/.test(newUpper)) {
        escalateRisk(
          state,
          "MEDIUM",
          35,
          "Foreign-key relationships require valid referenced tables and matching key columns."
        );
      }
      if (/\bDROP\b|\bCASCADE\b/.test(newUpper)) {
        escalateRisk(
          state,
          "CRITICAL",
          95,
          "The definition contains DROP or CASCADE keywords."
        );
      }
    } else if (change.change_type === "MODIFIED") {
      const oldParsed = parseTableDefinition(oldDefinition);
      const newParsed = parseTableDefinition(newDefinition);

      if (oldParsed.isStructured && newParsed.isStructured) {
        analyzeStructuredTableChange(oldParsed, newParsed, state);
      } else {
        analyzeRawModifiedDefinition(oldDefinition, newDefinition, state);
      }
    }

    return {
      ...change,
      risk_level: state.riskLevel,
      risk_score: state.score,
      risk_reasons: state.reasons,
      recommended_action: getRecommendation(state.riskLevel, change.change_type)
    };
  });
}

/**
 * Computes overall counts and average risk score across analyzed changes.
 */
function summarizeRisk(analyzedChanges = []) {
  const counts = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    CRITICAL: 0
  };

  let totalScore = 0;
  for (const item of analyzedChanges) {
    if (Object.hasOwn(counts, item.risk_level)) {
      counts[item.risk_level] += 1;
    }
    totalScore += item.risk_score;
  }

  const totalChanges = analyzedChanges.length;
  const averageRiskScore = totalChanges > 0 ? Math.round(totalScore / totalChanges) : 0;

  return {
    totalChanges,
    counts,
    averageRiskScore
  };
}

/**
 * Displays added, removed, and modified objects between two snapshots.
 */
function displayComparisonResults(oldSnapshot, newSnapshot, changes) {
  console.log(`\nSchema Comparison: v${oldSnapshot.version} (${oldSnapshot.name}) -> v${newSnapshot.version} (${newSnapshot.name})`);
  console.log("============================================================");

  if (changes.length === 0) {
    console.log("No differences found. Both snapshots have identical object definitions.");
    console.log("============================================================");
    return;
  }

  const addedCount = changes.filter((c) => c.change_type === "ADDED").length;
  const removedCount = changes.filter((c) => c.change_type === "REMOVED").length;
  const modifiedCount = changes.filter((c) => c.change_type === "MODIFIED").length;

  console.log(`Total Changes: ${changes.length} (ADDED: ${addedCount}, REMOVED: ${removedCount}, MODIFIED: ${modifiedCount})`);

  for (const change of changes) {
    console.log("\n------------------------------------------------------------");
    console.log(`Object: ${change.schema_name}.${change.object_name} (${change.object_type})`);
    console.log(`Change Type: ${change.change_type}`);

    if (change.change_type === "ADDED") {
      console.log("New Definition:");
      console.log(change.new_definition || "(empty)");
    } else if (change.change_type === "REMOVED") {
      console.log("Old Definition:");
      console.log(change.old_definition || "(empty)");
    } else if (change.change_type === "MODIFIED") {
      console.log("Old Definition:");
      console.log(change.old_definition || "(empty)");
      console.log("\nNew Definition:");
      console.log(change.new_definition || "(empty)");
    }
  }
  console.log("============================================================");
}

/**
 * Displays deterministic rule-based risk analysis and summary statistics.
 */
function displayRiskAnalysis(oldSnapshot, newSnapshot, analyzedChanges, summary) {
  console.log(`\nRisk Analysis Report: v${oldSnapshot.version} (${oldSnapshot.name}) -> v${newSnapshot.version} (${newSnapshot.name})`);
  console.log("Note: Uses deterministic rule-based checks (not AI/ML). No SQL was executed.");
  console.log("============================================================");

  if (analyzedChanges.length === 0) {
    console.log("No schema changes detected between these snapshots.");
  } else {
    for (const item of analyzedChanges) {
      console.log("\n------------------------------------------------------------");
      console.log(`Object Name : ${item.schema_name}.${item.object_name} (${item.object_type})`);
      console.log(`Change Type : ${item.change_type}`);
      console.log(`Risk Level  : ${item.risk_level}`);
      console.log(`Risk Score  : ${item.risk_score}/100`);
      console.log("Reason(s)   :");
      for (const reason of item.risk_reasons) {
        console.log(`  - ${reason}`);
      }
      console.log(`Action      : ${item.recommended_action}`);
    }
  }

  console.log("\n============================================================");
  console.log("RISK SUMMARY");
  console.log(`Total Detected Changes : ${summary.totalChanges}`);
  console.log(`LOW Risks              : ${summary.counts.LOW}`);
  console.log(`MEDIUM Risks           : ${summary.counts.MEDIUM}`);
  console.log(`HIGH Risks             : ${summary.counts.HIGH}`);
  console.log(`CRITICAL Risks         : ${summary.counts.CRITICAL}`);
  console.log(`Average Risk Score     : ${summary.averageRiskScore}/100`);
  console.log("============================================================");
}

module.exports = {
  compareSchemas,
  analyzeRisk,
  summarizeRisk,
  getRecommendation,
  parseTableDefinition,
  displayComparisonResults,
  displayRiskAnalysis
};
