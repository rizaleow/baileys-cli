import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import qrcodeTerminal from "qrcode-terminal";
import { openDb } from "./core/db/client";
import { runMigrations } from "./core/db/migrate";
import { EventBus } from "./core/events";
import { ensureProfileDirs, profilePaths } from "./core/profile";
import { createScheduler } from "./core/scheduler";
import { type MediaInput, sendMedia, sendText } from "./core/send";
import { startSocket } from "./core/socket";
import { serveTcp, serveUnix } from "./server/http";

export async function bootDaemon(opts: {
  profile: string;
  port?: number;
  pairingPhone?: string;
  printQR?: boolean;
}): Promise<void> {
  const paths = profilePaths(opts.profile);
  await ensureProfileDirs(paths);

  // Single-instance lock check
  if (existsSync(paths.lockPath)) {
    try {
      const raw = await readFile(paths.lockPath, "utf8");
      const lock = JSON.parse(raw) as { pid: number };
      try {
        process.kill(lock.pid, 0);
        throw new Error(`daemon already running for profile '${opts.profile}' (pid ${lock.pid})`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH") {
          // stale
          await unlink(paths.lockPath).catch(() => {});
        } else {
          throw e;
        }
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }

  const db = openDb(paths.dbPath);
  runMigrations(db);

  // Token for TCP
  let token: string | undefined;
  if (opts.port) {
    token =
      (await readFile(paths.tokenPath, "utf8").catch(() => null))?.trim() ||
      randomBytes(32).toString("hex");
    await writeFile(paths.tokenPath, token, { mode: 0o600 });
  }

  const events = new EventBus();

  // Placeholder runtime so HTTP server can be brought up before Baileys connects.
  // It'll be mutated in-place by startSocket via `runtime.current` over time.
  const runtime = {
    current: null,
    logger: undefined as unknown,
    mediaDir: paths.mediaDir,
    stop: async () => {},
  } as any;

  // Try to clean stale socket file
  if (existsSync(paths.socketPath)) await unlink(paths.socketPath).catch(() => {});

  const unixServer = serveUnix(paths.socketPath, { db, runtime, token });
  const tcpServer = opts.port ? serveTcp(opts.port, { db, runtime, token }) : null;

  // Write lockfile EARLY so parent process knows we're alive.
  await writeFile(
    paths.lockPath,
    JSON.stringify({
      pid: process.pid,
      socketPath: paths.socketPath,
      port: opts.port ?? null,
      tokenPath: opts.port ? paths.tokenPath : null,
      startedAt: Date.now(),
    }),
    { mode: 0o600 },
  );

  console.log(
    `bwa daemon up — profile=${opts.profile} pid=${process.pid} socket=${paths.socketPath}${opts.port ? ` tcp=127.0.0.1:${opts.port}` : ""}`,
  );

  // Now connect Baileys (network — may take seconds)
  const realRuntime = await startSocket({
    db,
    mediaDir: paths.mediaDir,
    events,
    pairingPhone: opts.pairingPhone,
    onQR: (qr) => {
      if (opts.printQR !== false) {
        qrcodeTerminal.generate(qr, { small: true });
        console.log("Scan the QR code above with WhatsApp.");
      }
    },
  });
  Object.assign(runtime, realRuntime);

  const scheduler = createScheduler({
    db,
    send: async (chat, payload) => {
      const sock = runtime.current;
      if (!sock) throw new Error("socket not connected");
      if (payload.kind === "text") return sendText(sock, chat, payload.text);
      const media: MediaInput =
        payload.mediaKind === "image"
          ? { kind: "image", path: payload.path, caption: payload.caption }
          : payload.mediaKind === "video"
            ? { kind: "video", path: payload.path, caption: payload.caption }
            : payload.mediaKind === "audio"
              ? { kind: "audio", path: payload.path }
              : {
                  kind: "document",
                  path: payload.path,
                  mimetype: payload.mimetype,
                  fileName: payload.fileName,
                };
      return sendMedia(sock, chat, media);
    },
  });
  scheduler.start();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${signal}] shutting down...`);
    try {
      scheduler.stop();
    } catch {}
    try {
      await runtime.stop();
    } catch {}
    try {
      unixServer.stop();
    } catch {}
    try {
      tcpServer?.stop();
    } catch {}
    try {
      db.$client.close();
    } catch {}
    await unlink(paths.lockPath).catch(() => {});
    await unlink(paths.socketPath).catch(() => {});
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Entry when invoked directly (e.g., `bun src/daemon.ts`)
if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      profile: { type: "string", default: "default" },
      port: { type: "string" },
      "pairing-code": { type: "string" },
    },
  });
  await bootDaemon({
    profile: values.profile!,
    port: values.port ? Number(values.port) : undefined,
    pairingPhone: values["pairing-code"] ?? undefined,
  });
}
