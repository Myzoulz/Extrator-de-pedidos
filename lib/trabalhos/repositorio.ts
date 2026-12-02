import { acessarBanco } from "@/lib/banco";
import type { PausaProvedor } from "@/lib/erros";
import type { Pedido } from "@/schemas/pedido";

export const MAX_TENTATIVAS_TRABALHO = 3;

export interface TrabalhoReservado {
  id: string;
  texto: string;
  token: string;
  tentativas: number;
}

export type ConclusaoTrabalho =
  | { estado: "concluido"; pedido: Pedido }
  | { estado: "pendente"; atrasoMs: number }
  | { estado: "falha"; motivo: "extracao" | "item_fora_do_cardapio" | "tentativas_esgotadas" };

export async function reservarTrabalho(provedor: string): Promise<TrabalhoReservado | null> {
  const { rows: [trabalho] } = await acessarBanco().query<TrabalhoReservado>(
    `WITH reservas_esgotadas AS (
       UPDATE extrator.trabalhos
       SET estado = 'falha', motivo_falha = 'tentativas_esgotadas',
           reserva_token = NULL, reserva_expira_em = NULL
       WHERE estado = 'processando' AND tentativas >= $1
         AND reserva_expira_em <= clock_timestamp()
     ), proximo AS (
       SELECT id FROM extrator.trabalhos
       WHERE tentativas < $1 AND (
         (estado = 'pendente' AND proxima_tentativa_em <= clock_timestamp())
         OR (estado = 'processando' AND reserva_expira_em <= clock_timestamp())
       )
       AND NOT EXISTS (
         SELECT 1 FROM extrator.pausas_provedor
         WHERE provedor = $2 AND (retomar_em IS NULL OR retomar_em > clock_timestamp())
       )
       ORDER BY criado_em, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE extrator.trabalhos AS t
     SET estado = 'processando',
         tentativas = t.tentativas + 1,
         reserva_token = gen_random_uuid(),
         reserva_expira_em = clock_timestamp() + interval '2 minutes'
     FROM proximo
     WHERE t.id = proximo.id
     RETURNING t.id, t.texto, t.reserva_token AS token, t.tentativas`,
    [MAX_TENTATIVAS_TRABALHO, provedor],
  );
  return trabalho ?? null;
}

export async function pausarProvedorPorTrabalho(
  { id, token }: TrabalhoReservado,
  provedor: string,
  pausa: PausaProvedor,
): Promise<boolean> {
  const { rowCount } = await acessarBanco().query(
    `WITH devolvido AS (
       UPDATE extrator.trabalhos
       SET estado = 'pendente', tentativas = tentativas - 1,
           proxima_tentativa_em = clock_timestamp(),
           reserva_token = NULL, reserva_expira_em = NULL
       WHERE id = $1 AND estado = 'processando' AND reserva_token = $2
         AND reserva_expira_em > clock_timestamp() AND tentativas > 0
       RETURNING id
     )
     INSERT INTO extrator.pausas_provedor AS atual (provedor, motivo, pausado_em, retomar_em)
     SELECT $3, $4, clock_timestamp(), clock_timestamp() + $5::double precision * interval '1 millisecond'
     FROM devolvido
     ON CONFLICT (provedor) DO UPDATE
     SET motivo = CASE WHEN atual.retomar_em IS NULL THEN atual.motivo ELSE EXCLUDED.motivo END,
         pausado_em = EXCLUDED.pausado_em,
         retomar_em = CASE
           WHEN atual.retomar_em IS NULL OR EXCLUDED.retomar_em IS NULL THEN NULL
           ELSE GREATEST(atual.retomar_em, EXCLUDED.retomar_em)
         END`,
    [id, token, provedor, pausa.motivo, pausa.esperaMs],
  );
  return rowCount === 1;
}

export async function retomarProvedor(provedor: string): Promise<boolean> {
  const { rowCount } = await acessarBanco().query(
    "DELETE FROM extrator.pausas_provedor WHERE provedor = $1",
    [provedor],
  );
  return rowCount === 1;
}

export async function finalizarTrabalho(
  { id, token }: TrabalhoReservado,
  conclusao: ConclusaoTrabalho,
): Promise<boolean> {
  const pedido = conclusao.estado === "concluido" ? JSON.stringify(conclusao.pedido) : null;
  const motivo = conclusao.estado === "falha" ? conclusao.motivo : null;
  const atrasoMs = conclusao.estado === "pendente" ? conclusao.atrasoMs : null;
  const { rowCount } = await acessarBanco().query(
    `UPDATE extrator.trabalhos
     SET estado = $3, pedido = $4::jsonb, motivo_falha = $5,
         proxima_tentativa_em = COALESCE(clock_timestamp() + $6::double precision * interval '1 millisecond', proxima_tentativa_em),
         reserva_token = NULL, reserva_expira_em = NULL
     WHERE id = $1 AND estado = 'processando' AND reserva_token = $2
       AND reserva_expira_em > clock_timestamp()`,
    [id, token, conclusao.estado, pedido, motivo, atrasoMs],
  );
  return rowCount === 1;
}
