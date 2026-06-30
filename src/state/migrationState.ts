import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createEmptyState,
  ensureDir,
  readJson,
  writeJson,
  type MigrationState,
} from "../types.js";

export async function loadState(statePath: string): Promise<MigrationState | null> {
  try {
    return await readJson<MigrationState>(statePath);
  } catch {
    return null;
  }
}

export async function saveState(statePath: string, state: MigrationState): Promise<void> {
  await writeJson(statePath, state);
}

export async function getOrCreateState(
  statePath: string,
  source: string,
  target: string,
): Promise<MigrationState> {
  const existing = await loadState(statePath);
  if (existing) {
    return existing;
  }
  const state = createEmptyState(source, target);
  await saveState(statePath, state);
  return state;
}

export function getIssueMapping(
  state: MigrationState,
  sourceNumber: number,
): MigrationState["issues"][string] | undefined {
  return state.issues[String(sourceNumber)];
}

export function setIssueMapping(
  state: MigrationState,
  mapping: MigrationState["issues"][string],
): void {
  state.issues[String(mapping.sourceNumber)] = mapping;
}

export async function ensureMigrationDirs(migrationDir: string): Promise<void> {
  await ensureDir(migrationDir);
  await ensureDir(path.join(migrationDir, "export"));
  await ensureDir(path.join(migrationDir, "git"));
  await ensureDir(path.join(migrationDir, "logs"));
}

export async function appendLog(migrationDir: string, message: string): Promise<void> {
  const logPath = path.join(migrationDir, "logs", "migration.log");
  const line = `[${new Date().toISOString()}] ${message}\n`;
  await ensureDir(path.dirname(logPath));
  try {
    const existing = await readFile(logPath, "utf8");
    await writeFile(logPath, existing + line, "utf8");
  } catch {
    await writeFile(logPath, line, "utf8");
  }
}
