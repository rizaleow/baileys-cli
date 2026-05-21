#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { DEFAULT_PROFILE } from "../core/profile";
import { chatsList } from "./commands/chats";
import { daemonStart, daemonStatus, daemonStop, runDaemon } from "./commands/daemon";
import { login, logout } from "./commands/login";
import { messagesList } from "./commands/messages";
import { contactsList, groupsList, search } from "./commands/misc";
import { queueAdd, queueCancel, queueList } from "./commands/queue";
import { sendMedia, sendText } from "./commands/send";
import type { ClientOpts } from "./httpClient";

const USAGE = `bwa <command> [args...] [--profile <name>]

Daemon:
  daemon start [--port N] [--foreground]
  daemon stop
  daemon status

Auth:
  login [--pairing-code +<phone>]
  logout

Read:
  chats list [--limit N] [--group | --dm] [--search Q]
  messages list <jid> [--since ISO] [--limit N]
  contacts list
  groups list
  search <query> [--chat <jid>] [--since ISO]

Send:
  send text <jid|@name|+phone> <text>
  send media <jid> <path> [--caption TEXT] [--kind image|video|audio|document]

Queue:
  queue add <jid> <text> [--at ISO] [--idem KEY]
  queue list [--status pending|sent|failed|cancelled]
  queue cancel <id>
`;

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    console.log(USAGE);
    return 0;
  }

  // First, pull out --profile (or --profile=X) anywhere in argv
  let profile: string = DEFAULT_PROFILE;
  const eqIdx = argv.findIndex((a) => a.startsWith("--profile="));
  if (eqIdx >= 0) {
    profile = argv[eqIdx]!.slice("--profile=".length);
    argv.splice(eqIdx, 1);
  } else {
    const flagIdx = argv.indexOf("--profile");
    if (flagIdx >= 0) {
      profile = argv[flagIdx + 1] ?? DEFAULT_PROFILE;
      argv.splice(flagIdx, 2);
    }
  }

  const opts: ClientOpts = { profile };
  const [cmd, sub, ...rest] = argv;

  switch (cmd) {
    case "__run-daemon":
      return runDaemon(profile, rest);

    case "daemon": {
      if (sub === "start") {
        const { values } = parseArgs({
          args: rest,
          options: { port: { type: "string" }, foreground: { type: "boolean" } },
          allowPositionals: true,
        });
        await daemonStart(profile, {
          port: values.port ? Number(values.port) : undefined,
          foreground: !!values.foreground,
        });
        return 0;
      }
      if (sub === "stop") {
        await daemonStop(profile);
        return 0;
      }
      if (sub === "status") {
        await daemonStatus(profile);
        return 0;
      }
      console.error(`unknown daemon subcommand: ${sub}`);
      return 1;
    }

    case "login": {
      const { values } = parseArgs({
        args: rest,
        options: { "pairing-code": { type: "string" } },
        allowPositionals: true,
      });
      await login(profile, values["pairing-code"] ?? null);
      return 0;
    }
    case "logout":
      await logout(profile);
      return 0;

    case "chats": {
      if (sub !== "list") {
        console.error("usage: chats list");
        return 1;
      }
      const { values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          limit: { type: "string" },
          group: { type: "boolean" },
          dm: { type: "boolean" },
          search: { type: "string" },
        },
      });
      await chatsList(opts, {
        limit: values.limit ? Number(values.limit) : undefined,
        group: !!values.group,
        dm: !!values.dm,
        search: values.search,
      });
      return 0;
    }

    case "messages": {
      if (sub !== "list") {
        console.error("usage: messages list <jid>");
        return 1;
      }
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { since: { type: "string" }, limit: { type: "string" } },
      });
      const jid = positionals[0];
      if (!jid) {
        console.error("jid required");
        return 1;
      }
      await messagesList(opts, jid, {
        since: values.since,
        limit: values.limit ? Number(values.limit) : undefined,
      });
      return 0;
    }

    case "send": {
      if (sub === "text") {
        const [chat, ...words] = rest;
        if (!chat || words.length === 0) {
          console.error("usage: send text <jid> <text...>");
          return 1;
        }
        await sendText(opts, chat, words.join(" "));
        return 0;
      }
      if (sub === "media") {
        const { values, positionals } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { caption: { type: "string" }, kind: { type: "string" } },
        });
        const [chat, path] = positionals;
        if (!chat || !path) {
          console.error("usage: send media <jid> <path>");
          return 1;
        }
        await sendMedia(opts, chat, path, { caption: values.caption, kind: values.kind as any });
        return 0;
      }
      console.error("usage: send text|media");
      return 1;
    }

    case "queue": {
      if (sub === "add") {
        const { values, positionals } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { at: { type: "string" }, idem: { type: "string" } },
        });
        const [chat, ...words] = positionals;
        if (!chat || words.length === 0) {
          console.error("usage: queue add <jid> <text...>");
          return 1;
        }
        await queueAdd(opts, chat, words.join(" "), { at: values.at, idem: values.idem });
        return 0;
      }
      if (sub === "list") {
        const { values } = parseArgs({
          args: rest,
          options: { status: { type: "string" } },
          allowPositionals: true,
        });
        await queueList(opts, { status: values.status });
        return 0;
      }
      if (sub === "cancel") {
        const id = Number(rest[0]);
        if (!id) {
          console.error("usage: queue cancel <id>");
          return 1;
        }
        await queueCancel(opts, id);
        return 0;
      }
      console.error("usage: queue add|list|cancel");
      return 1;
    }

    case "search": {
      const { values, positionals } = parseArgs({
        args: [sub ?? "", ...rest].filter(Boolean) as string[],
        allowPositionals: true,
        options: { chat: { type: "string" }, since: { type: "string" } },
      });
      const query = positionals.join(" ");
      if (!query) {
        console.error("usage: search <query>");
        return 1;
      }
      await search(opts, query, { chat: values.chat, since: values.since });
      return 0;
    }

    case "contacts":
      await contactsList(opts);
      return 0;
    case "groups":
      await groupsList(opts);
      return 0;

    default:
      console.error(`unknown command: ${cmd}`);
      console.error(USAGE);
      return 1;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
