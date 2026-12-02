import { acessarBanco } from "@/lib/banco";
import type { ChaveMensagem } from "@/schemas/lote";

const TAMANHO_PAGINA = 50;

interface FalhaTrabalho extends ChaveMensagem {
  trabalhoId: string;
  ciclo: number;
  tentativas: number;
  motivoFalha: string | null;
  falhouEm: Date | null;
}

interface HistoricoTrabalho extends FalhaTrabalho {
  estado: "pendente" | "processando" | "concluido" | "falha";
  eventos: {
    ciclo: number;
    tentativa: number;
    evento: string;
    registradoEm: string;
    motivoFalha: string | null;
    proximaTentativaEm: string | null;
  }[];
}

export async function listarFalhas(pagina: number) {
  const { rows } = await acessarBanco().query<FalhaTrabalho>(
    `SELECT id AS "trabalhoId", origem, id_mensagem AS "idMensagem",
       ciclo, tentativas, motivo_falha AS "motivoFalha", falhou_em AS "falhouEm"
     FROM extrator.trabalhos
     WHERE estado = 'falha'
     ORDER BY falhou_em DESC NULLS LAST, id
     LIMIT $1 OFFSET $2`,
    [TAMANHO_PAGINA, (pagina - 1) * TAMANHO_PAGINA],
  );
  return { pagina, falhas: rows };
}

export async function consultarHistorico({ origem, idMensagem }: ChaveMensagem) {
  const { rows: [historico] } = await acessarBanco().query<HistoricoTrabalho>(
    `SELECT t.id AS "trabalhoId", t.origem, t.id_mensagem AS "idMensagem",
       t.estado, t.ciclo, t.tentativas, t.motivo_falha AS "motivoFalha", t.falhou_em AS "falhouEm",
       (SELECT COALESCE(json_agg(json_build_object(
         'ciclo', e.ciclo, 'tentativa', e.tentativa, 'evento', e.evento,
         'registradoEm', e.registrado_em, 'motivoFalha', e.motivo_falha,
         'proximaTentativaEm', e.proxima_tentativa_em
       ) ORDER BY e.id), '[]'::json)
       FROM extrator.trabalho_eventos e WHERE e.trabalho_id = t.id) AS eventos
     FROM extrator.trabalhos t
     WHERE t.origem = $1 AND t.id_mensagem = $2`,
    [origem, idMensagem],
  );
  return historico ?? null;
}

export async function reprocessarFalha({ origem, idMensagem }: ChaveMensagem, cicloFalho: number) {
  const { rows: [trabalho] } = await acessarBanco().query<{ trabalhoId: string; ciclo: number }>(
    `UPDATE extrator.trabalhos
     SET estado = 'pendente', ciclo = ciclo + 1, tentativas = 0,
         motivo_falha = NULL, proxima_tentativa_em = clock_timestamp()
     WHERE origem = $1 AND id_mensagem = $2 AND estado = 'falha' AND ciclo = $3
     RETURNING id AS "trabalhoId", ciclo`,
    [origem, idMensagem, cicloFalho],
  );
  return trabalho ?? null;
}
