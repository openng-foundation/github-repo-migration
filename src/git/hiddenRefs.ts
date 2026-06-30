import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { gitExecArgs, gitMigrationEnv } from "./urls.js";

const execFileAsync = promisify(execFile);

/** Ref namespaces GitHub rejects on push ("deny updating a hidden ref"). */
export const GITHUB_UNPUSHABLE_REF_PREFIXES = ["refs/pull/", "refs/review/"] as const;

export function isUnpushableRef(ref: string): boolean {
  return GITHUB_UNPUSHABLE_REF_PREFIXES.some((prefix) => ref.startsWith(prefix));
}

async function gitUpdateRefStdin(mirrorPath: string, commands: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn("git", gitExecArgs("update-ref", "--stdin"), {
      cwd: mirrorPath,
      env: gitMigrationEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer | string) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr.trim() || `git update-ref --stdin exited with code ${code}`));
    });
    child.stdin.write(commands);
    child.stdin.end();
  });
}

/**
 * Remove refs that cannot be pushed to GitHub before `git push --mirror`.
 * Returns the number of refs deleted.
 */
export async function stripHiddenRefs(mirrorPath: string): Promise<number> {
  const listArgs = gitExecArgs(
    "for-each-ref",
    "--format=%(refname)",
    ...GITHUB_UNPUSHABLE_REF_PREFIXES,
  );

  let stdout: string;
  try {
    ({ stdout } = await execFileAsync("git", listArgs, {
      cwd: mirrorPath,
      env: gitMigrationEnv(),
      maxBuffer: 64 * 1024 * 1024,
    }));
  } catch {
    return 0;
  }

  const refs = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((ref) => ref.length > 0 && isUnpushableRef(ref));

  if (refs.length === 0) {
    return 0;
  }

  const deleteCommands = `${refs.map((ref) => `delete ${ref}`).join("\n")}\n`;
  await gitUpdateRefStdin(mirrorPath, deleteCommands);

  return refs.length;
}
