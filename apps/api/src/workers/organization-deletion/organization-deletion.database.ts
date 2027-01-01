import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";

const connectionString = process.env.DATABASE_DELETION_WORKER_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_DELETION_WORKER_URL environment variable is not defined",
  );
}

const adapter = new PrismaPg({
  connectionString,
});

const deletionWorkerPrisma = new PrismaClient({
  adapter,
});

export default deletionWorkerPrisma;
