import NodeCache from "@cacheable/node-cache";
import type { Boom } from "@hapi/boom";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino, { type Logger } from "pino";
import { useDrizzleAuthState } from "./auth";
import type { BWADb } from "./db/client";
import type { EventBus } from "./events";
import { downloadAndStore, getMessageMediaInfo } from "./media";
import { getMessageProto, ingestEvents } from "./store";

export type SocketRuntime = {
  current: WASocket | null;
  logger: Logger;
  mediaDir: string;
  stop: () => Promise<void>;
};

const BACKOFF_MS = [1000, 2000, 5000, 15000, 60000];

export async function startSocket(opts: {
  db: BWADb;
  mediaDir: string;
  events: EventBus;
  logger?: Logger;
  onQR?: (qr: string) => void;
  pairingPhone?: string;
}): Promise<SocketRuntime> {
  const logger = opts.logger ?? pino({ level: "silent" });
  const runtime: SocketRuntime = {
    current: null,
    logger,
    mediaDir: opts.mediaDir,
    stop: async () => {
      stopped = true;
      try {
        runtime.current?.end(undefined);
      } catch {}
      runtime.current = null;
    },
  };

  let stopped = false;
  let attempt = 0;

  const connect = async () => {
    if (stopped) return;
    const { state, saveCreds } = await useDrizzleAuthState(opts.db);
    const { version } = await fetchLatestBaileysVersion();
    const msgRetryCounterCache = new NodeCache() as any;

    const sock = makeWASocket({
      version,
      logger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      msgRetryCounterCache,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: true,
      getMessage: async (key) => (key.id ? getMessageProto(opts.db, key.id) : undefined),
    });

    runtime.current = sock;

    if (opts.pairingPhone && !state.creds.registered) {
      // Slight delay so socket is ready
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(opts.pairingPhone!);
          console.log(`Pairing code: ${code}`);
        } catch (err) {
          logger.error({ err }, "pairing code request failed");
        }
      }, 1500);
    }

    sock.ev.on("creds.update", saveCreds);

    sock.ev.process(async (events) => {
      if (events["connection.update"]) {
        const { connection, lastDisconnect, qr } = events["connection.update"];
        if (qr && opts.onQR) opts.onQR(qr);
        if (connection === "open") {
          attempt = 0;
          opts.events.emit("connection.update", { connected: true });
        }
        if (connection === "close") {
          const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
          const shouldReconnect = code !== DisconnectReason.loggedOut;
          opts.events.emit("connection.update", {
            connected: false,
            reason: lastDisconnect?.error?.message,
          });
          runtime.current = null;
          if (shouldReconnect && !stopped) {
            const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
            attempt++;
            setTimeout(() => {
              connect().catch((e) => logger.error({ e }, "reconnect failed"));
            }, delay);
          }
        }
      }

      if (stopped) return;

      // Persist everything else
      try {
        ingestEvents(opts.db, events);
      } catch (err) {
        logger.warn({ err }, "ingestEvents failed");
      }

      // Media download (best-effort) + new-message event
      const upsert = events["messages.upsert"];
      if (upsert && upsert.type === "notify") {
        for (const m of upsert.messages) {
          if (m.key.id) {
            opts.events.emit("message.new", {
              id: m.key.id,
              chatJid: m.key.remoteJid ?? "",
              fromMe: !!m.key.fromMe,
            });
          }
          if (getMessageMediaInfo(m.message)) {
            downloadAndStore(opts.db, m, opts.mediaDir).catch((err) =>
              logger.warn({ err, id: m.key.id }, "media download failed"),
            );
          }
        }
      }
    });
  };

  await connect();
  return runtime;
}
