import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureProfileDirs, profilePaths } from "../../core/profile";
import { bootDaemon } from "../../daemon";

type Lock = { pid: number; socketPath: string; port: number | null; startedAt: number };

async function readLock(profile: string): Promise<Lock | null> {
  const { lockPath } = profilePaths(profile);
  if (!existsSync(lockPath)) return null;
  return JSON.parse(await readFile(lockPath, "utf8")) as Lock;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isCompiledBinary(): boolean {
  // In a compiled Bun binary, process.execPath is the binary itself.
  // In dev, process.execPath is the bun runtime.
  const exe = process.execPath.split(/[/\\]/).pop() ?? "";
  return exe !== "bun" && exe !== "bun.exe";
}

function daemonScriptPath(): string {
  return fileURLToPath(new URL("../../daemon.ts", import.meta.url));
}

function spawnCommand(profile: string, port: number | undefined): string[] {
  if (isCompiledBinary()) {
    // Re-exec ourselves with the hidden __run-daemon subcommand.
    const cmd = [process.execPath, "__run-daemon", `--profile=${profile}`];
    if (port) cmd.push(`--port=${port}`);
    return cmd;
  }
  const cmd = ["bun", daemonScriptPath(), `--profile=${profile}`];
  if (port) cmd.push(`--port=${port}`);
  return cmd;
}

export async function daemonStart(
  profile: string,
  flags: { port?: number; foreground?: boolean },
): Promise<void> {
  const lock = await readLock(profile);
  if (lock && isAlive(lock.pid)) {
    console.error(`daemon already running (pid ${lock.pid})`);
    return;
  }
  if (flags.foreground) {
    await bootDaemon({ profile, port: flags.port });
    // bootDaemon installs signal handlers; this promise resolves immediately,
    // so park here until SIGINT/SIGTERM tears the process down.
    await new Promise<void>(() => {});
    return;
  }

  // Detached: spawn bun running our daemon entry; redirect stdio to log file.
  const paths = profilePaths(profile);
  await ensureProfileDirs(paths);
  const logDir = join(homedir(), ".bwa", profile, "logs");
  await mkdir(logDir, { recursive: true });
  const logPath = join(logDir, `daemon-${Date.now()}.log`);
  await Bun.write(logPath, ""); // touch

  const cmd = spawnCommand(profile, flags.port);
  const proc = Bun.spawn(cmd, {
    stdin: "ignore",
    stdout: Bun.file(logPath),
    stderr: Bun.file(logPath),
    env: { ...process.env },
  });
  proc.unref();

  // Wait briefly for lockfile to appear so we can confirm
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const l = await readLock(profile);
    if (l && isAlive(l.pid)) {
      console.log(`daemon started (pid ${l.pid}) — log: ${logPath}`);
      return;
    }
    await Bun.sleep(100);
  }
  console.error(`daemon failed to start — check ${logPath}`);
  process.exitCode = 1;
}

export async function daemonStop(profile: string): Promise<void> {
  const lock = await readLock(profile);
  if (!lock) {
    console.log("daemon not running");
    return;
  }
  if (!isAlive(lock.pid)) {
    console.log("daemon was not alive (stale lock)");
    return;
  }
  try {
    process.kill(lock.pid, "SIGTERM");
  } catch (e) {
    console.error(`SIGTERM failed: ${(e as Error).message}`);
    return;
  }
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!isAlive(lock.pid)) {
      console.log(`stopped (pid ${lock.pid})`);
      return;
    }
    await Bun.sleep(100);
  }
  console.error(`daemon did not exit within 10s (pid ${lock.pid})`);
  process.exitCode = 1;
}

export async function daemonStatus(profile: string): Promise<void> {
  const root = join(homedir(), ".bwa");
  if (!existsSync(root)) {
    console.log("no profiles");
    return;
  }
  const { readdir } = await import("node:fs/promises");
  const entries = profile ? [profile] : await readdir(root);
  for (const name of entries) {
    const l = await readLock(name).catch(() => null);
    if (!l) {
      console.log(`${name}\tstopped`);
      continue;
    }
    const alive = isAlive(l.pid);
    console.log(
      `${name}\t${alive ? "running" : "stale"}\tpid=${l.pid}\tsocket=${l.socketPath}${l.port ? `\ttcp=127.0.0.1:${l.port}` : ""}`,
    );
  }
  void dirname; // unused-import suppression for callers using imports we kept
}

// Hidden subcommand: child entry — actually defer to bootDaemon directly.
export async function runDaemon(profile: string, rest: string[]): Promise<number> {
  const { parseArgs } = await import("node:util");
  const { values } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { port: { type: "string" }, "pairing-code": { type: "string" } },
  });
  await bootDaemon({
    profile,
    port: values.port ? Number(values.port) : undefined,
    pairingPhone: values["pairing-code"] ?? undefined,
  });
  await new Promise<void>(() => {});
  return 0;
}
