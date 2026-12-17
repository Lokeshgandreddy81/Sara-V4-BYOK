import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Request, Response } from "express";
import {
  verifyVaultHealth,
  getVaultAttestationFingerprint,
} from "../../../domains/credentials/application/credentialVault.js";
import {
  getDatabaseClient,
  getDatabaseDriverName,
  isPostgresRequired,
} from "../../database/databaseClient.js";

const execFileAsync = promisify(execFile);

export async function getHealthz(_req: Request, res: Response): Promise<void> {
  let dbOk = false;
  try {
    const db = getDatabaseClient();
    const row = await db.get<{ ok?: number | string }>("SELECT 1 AS ok");
    dbOk = row !== undefined && (row.ok === 1 || row.ok === "1");
  } catch {
    dbOk = false;
  }

  const driver = getDatabaseDriverName();
  if (!dbOk || (isPostgresRequired() && driver !== "postgres")) {
    res.status(503).json({
      status: "unhealthy",
      database: "error",
      driver,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  res.status(200).json({
    status: "ok",
    database: "ok",
    driver,
    version: "0.1.0",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
}

export async function getReadyz(_req: Request, res: Response): Promise<void> {
  let pythonAvailable = false;
  try {
    const { stdout } = await execFileAsync("python3", ["--version"]);
    pythonAvailable = Boolean(stdout && stdout.toLowerCase().includes("python"));
  } catch {
    pythonAvailable = false;
  }

  const vaultHealth = verifyVaultHealth();
  const vaultAttestation = getVaultAttestationFingerprint();
  let persistentStorageReady = false;
  try {
    const driver = getDatabaseDriverName();
    if (!isPostgresRequired() || driver === "postgres") {
      await getDatabaseClient().get("SELECT 1 FROM conversations LIMIT 1");
      persistentStorageReady = true;
    }
  } catch {
    persistentStorageReady = false;
  }

  const ready = vaultHealth.healthy && persistentStorageReady;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "degraded",
    pythonAvailable,
    vaultHealthy: vaultHealth.healthy,
    vaultAttestation: vaultAttestation.status,
    persistentStorageReady,
    timestamp: new Date().toISOString(),
  });
}
