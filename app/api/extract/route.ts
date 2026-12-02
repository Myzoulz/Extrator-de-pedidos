import { z } from "zod";
import { itensForaDoCardapio } from "@/lib/cardapio";
import {
  EntradaInvalidaError,
  ProvedorError,
  SaidaInvalidaError,
  extrairPedido,
} from "@/lib/extrair-pedido";
import { pedidoSchema, type Pedido } from "@/schemas/pedido";

export const maxDuration = 60;

const corpoSchema = z.object({
  texto: z.string().trim().min(1, "Envie uma mensagem de pedido.").max(4000),
});
const revisaoSchema = z.object({ pedido: pedidoSchema });

function erro(mensagem: string, status: number, extra?: unknown) {
  return Response.json({ erro: mensagem, ...(extra ? { detalhes: extra } : {}) }, { status });
}

function rejeitarPedido(pedido: Pedido, pendencias: ReturnType<typeof itensForaDoCardapio>) {
  const itensIndisponiveis = [...new Set(pendencias.map(({ nome }) => nome))];
  const temSugestao = pendencias.some(({ sugestao }) => sugestao !== null);
  return erro(
    `Existem itens no pedido que não estão disponíveis no cardápio (${itensIndisponiveis.join(", ")}).`,
    422,
    {
      itensIndisponiveis,
      ...(temSugestao ? { revisao: { pedido, pendencias } } : {}),
    },
  );
}

export async function POST(request: Request) {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return erro("Corpo da requisição não é um JSON válido.", 400);
  }

  const entrada = corpoSchema.safeParse(corpo);
  if (!entrada.success) {
    return erro(
      entrada.error.issues[0]?.message ?? "Entrada inválida.",
      400,
      entrada.error.issues,
    );
  }

  try {
    const { pedido, tentativas, uso } = await extrairPedido(entrada.data.texto);
    const pendencias = itensForaDoCardapio(pedido.itens);
    if (pendencias.length > 0) return rejeitarPedido(pedido, pendencias);
    return Response.json({ pedido, tentativas, uso });
  } catch (e) {
    if (e instanceof EntradaInvalidaError) {
      return erro(e.message, 400);
    }
    if (e instanceof SaidaInvalidaError) {
      return erro(e.message, 422, e.detalhes);
    }
    if (e instanceof ProvedorError) {
      const status = e.message.includes("não configurada") ? 500 : 502;
      return erro(e.message, status);
    }
    console.error("[extract] erro inesperado:", e);
    return erro("Erro inesperado ao extrair o pedido.", 500);
  }
}

export async function PATCH(request: Request) {
  const corpo = await request.json().catch(() => null);
  const entrada = revisaoSchema.safeParse(corpo);
  if (!entrada.success || entrada.data.pedido.itens.length === 0) {
    return erro("Envie um pedido válido para confirmar as sugestões.", 400);
  }

  const { pedido } = entrada.data;
  const pendencias = itensForaDoCardapio(pedido.itens);
  if (pendencias.some(({ sugestao }) => sugestao === null)) return rejeitarPedido(pedido, pendencias);

  const sugestoes = new Map(pendencias.map(({ indice, sugestao }) => [indice, sugestao]));
  const itens = pedido.itens.map((item, indice) => {
    const sugestao = sugestoes.get(indice);
    return sugestao ? { ...item, nome: sugestao.nome } : item;
  });
  return Response.json({ pedido: { ...pedido, itens } });
}
