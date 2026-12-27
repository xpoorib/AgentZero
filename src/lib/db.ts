import { PrismaClient } from "../../generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Prisma client via driver adapters.
 *
 * Driver adapters run the Prisma query engine as WASM shipped inside the npm
 * packages — no native engine binary downloads (binaries.prisma.sh) are
 * needed at install/build time, which keeps builds reproducible in restricted
 * CI/sandbox environments. SQLite/libsql is the zero-infra default;
 * PostgreSQL (change the datasource provider in prisma/schema.prisma) uses
 * the pg adapter with the same client code.
 */
function createClient(): PrismaClient {
  const url = process.env.DATABASE_URL || "file:./dev.db";
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const adapter = new PrismaPg({ connectionString: url });
    return new PrismaClient({ adapter });
  }
  // @libsql/client accepts "file:dev.db" / "file:./dev.db" / ":memory:".
  const libsqlUrl = url.startsWith("file:") ? url : `file:${url}`;
  const adapter = new PrismaLibSql({ url: libsqlUrl });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
