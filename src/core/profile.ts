import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_PROFILE = "default";

export type ProfilePaths = {
  name: string;
  root: string;
  dbPath: string;
  mediaDir: string;
  socketPath: string;
  lockPath: string;
  tokenPath: string;
};

export function profilePaths(name: string = DEFAULT_PROFILE): ProfilePaths {
  const root = join(homedir(), ".bwa", name);
  return {
    name,
    root,
    dbPath: join(root, "sqlite.db"),
    mediaDir: join(root, "media"),
    socketPath: join(root, "api.sock"),
    lockPath: join(root, "daemon.lock"),
    tokenPath: join(root, "token"),
  };
}

export async function ensureProfileDirs(p: ProfilePaths): Promise<void> {
  await mkdir(p.root, { recursive: true });
  await mkdir(p.mediaDir, { recursive: true });
}
