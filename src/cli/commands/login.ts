import { clearAuth } from "../../core/auth";
import { openDb } from "../../core/db/client";
import { runMigrations } from "../../core/db/migrate";
import { ensureProfileDirs, profilePaths } from "../../core/profile";
import { bootDaemon } from "../../daemon";

export async function login(profile: string, pairingPhone: string | null): Promise<void> {
  console.log(
    pairingPhone
      ? `Requesting pairing code for ${pairingPhone}…`
      : "Starting login — a QR code will be printed when ready.",
  );
  // Foreground daemon; QR / pairing code printed by daemon. User Ctrl+C after seeing "Connected".
  await bootDaemon({
    profile,
    pairingPhone: pairingPhone ?? undefined,
    printQR: true,
  });
  // Park until SIGINT.
  await new Promise<void>(() => {});
}

export async function logout(profile: string): Promise<void> {
  const paths = profilePaths(profile);
  await ensureProfileDirs(paths);
  const db = openDb(paths.dbPath);
  runMigrations(db);
  clearAuth(db);
  db.$client.close();
  console.log(
    `auth cleared for profile '${profile}'. Run 'bwa daemon stop' if the daemon is still running.`,
  );
}
