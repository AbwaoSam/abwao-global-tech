import logger from "../../config/logger";

import {
  runOrganizationDeletionWorker,
  stopOrganizationDeletionWorker,
} from "./organization-deletion.worker";

let shutdownStarted = false;

function shutdown(signal: string): void {
  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;

  logger.info({ signal }, "Organization deletion worker shutdown requested");

  stopOrganizationDeletionWorker();
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

runOrganizationDeletionWorker().catch((error: unknown) => {
  logger.fatal({ error }, "Organization deletion worker crashed");
  process.exitCode = 1;
});
