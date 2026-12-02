import { Pool } from "pg";
import type { LoteEntrada } from "@/schemas/lote";

type EstadoTrabalho = "pendente" | "processando" | "concluido" | "falha";

interface LinhaLote {
  id: string;
  criadoEm: Date;
  mensagens: {
    trabalhoId: string;
    idMensagem: string;
    origem: string;
    estado: EstadoTrabalho;
  }[];
}

let pool: Pool | undefined;

function acessarBanco(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL não configurada.");

    pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    pool.on("error", (erro) => console.error("[lotes] Falha em conexão ociosa.", erro.name));
  }
  return pool;
}

export class ConflitoMensagemError extends Error {
  constructor(readonly idMensagem: string) {
    super("O mesmo ID de mensagem foi enviado com conteúdo diferente.");
  }
}

export async function registrarLote({ origem, mensagens }: LoteEntrada) {
  const textosPorId = new Map<string, string>();
  for (const { idMensagem, texto } of mensagens) {
    const anterior = textosPorId.get(idMensagem);
    if (anterior !== undefined && anterior !== texto) throw new ConflitoMensagemError(idMensagem);

    textosPorId.set(idMensagem, texto);
  }

  const trabalhos = [...textosPorId.entries()]
    .map(([idMensagem, texto], indice) => ({ idMensagem, texto, posicao: indice + 1 }))
    .sort((a, b) => a.idMensagem < b.idMensagem ? -1 : 1);
  const cliente = await acessarBanco().connect();
  let descartarConexao = false;

  try {
    await cliente.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const { rows: [lote] } = await cliente.query<{ id: string }>(
      "INSERT INTO extrator.lotes DEFAULT VALUES RETURNING id",
    );

    for (const { idMensagem, texto, posicao } of trabalhos) {
      const chave = [origem, idMensagem];
      const { rows: [novo] } = await cliente.query<{ id: string; texto: string }>(
        `INSERT INTO extrator.trabalhos (origem, id_mensagem, texto)
         VALUES ($1, $2, $3)
         ON CONFLICT (origem, id_mensagem) DO NOTHING
         RETURNING id, texto`,
        [...chave, texto],
      );
      const trabalho = novo ?? (await cliente.query<{ id: string; texto: string }>(
        `SELECT id, texto FROM extrator.trabalhos
         WHERE origem = $1 AND id_mensagem = $2
         FOR KEY SHARE`,
        chave,
      )).rows[0];

      if (!trabalho) throw new Error("O trabalho existente não foi localizado.");
      if (trabalho.texto !== texto) throw new ConflitoMensagemError(idMensagem);

      await cliente.query(
        "INSERT INTO extrator.lote_trabalhos (lote_id, trabalho_id, posicao) VALUES ($1, $2, $3)",
        [lote.id, trabalho.id, posicao],
      );
    }

    await cliente.query("COMMIT");
    return { id: lote.id, totalMensagens: trabalhos.length };
  } catch (erro) {
    await cliente.query("ROLLBACK").catch(() => { descartarConexao = true; });
    throw erro;
  } finally {
    cliente.release(descartarConexao);
  }
}

export async function consultarLote(id: string) {
  const { rows: [lote] } = await acessarBanco().query<LinhaLote>(
    `SELECT l.id, l.criado_em AS "criadoEm",
       COALESCE(json_agg(json_build_object(
         'trabalhoId', t.id,
         'idMensagem', t.id_mensagem,
         'origem', t.origem,
         'estado', t.estado
       ) ORDER BY lt.posicao) FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS mensagens
     FROM extrator.lotes AS l
     LEFT JOIN extrator.lote_trabalhos AS lt ON lt.lote_id = l.id
     LEFT JOIN extrator.trabalhos AS t ON t.id = lt.trabalho_id
     WHERE l.id = $1
     GROUP BY l.id, l.criado_em`,
    [id],
  );
  if (!lote) return null;

  const porEstado: Record<EstadoTrabalho, number> = {
    pendente: 0,
    processando: 0,
    concluido: 0,
    falha: 0,
  };
  for (const { estado } of lote.mensagens) porEstado[estado]++;

  return { ...lote, totalMensagens: lote.mensagens.length, porEstado };
}
