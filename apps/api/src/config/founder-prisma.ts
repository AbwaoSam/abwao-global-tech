import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

let founderPrisma: PrismaClient | null = null;

export function getFounderPrisma(): PrismaClient {
  if (founderPrisma) {
    return founderPrisma;
  }

  const connectionString = process.env.FOUNDER_DATABASE_URL;

  if (!connectionString) {
    throw new Error("FOUNDER_DATABASE_URL environment variable is not defined");
  }

  const adapter = new PrismaPg({
    connectionString,
  });

  founderPrisma = new PrismaClient({
    adapter,
  });

  return founderPrisma;
}
