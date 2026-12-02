import { Pool } from "pg";

let pool: Pool | undefined;

export function acessarBanco(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL || undefined;
    if (!connectionString && !process.env.PGHOST) {
      throw new Error("Configure DATABASE_URL ou PGHOST para conectar ao PostgreSQL.");
    }

    pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    pool.on("error", (erro) => console.error("[banco] Falha em conexão ociosa.", erro.name));
  }
  return pool;
}

export async function encerrarBanco() {
  const conexoes = pool;
  pool = undefined;
  await conexoes?.end();
}
