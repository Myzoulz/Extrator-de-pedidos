import { buscarPrecoCentavos } from "@/lib/cardapio";
import { FalhaTransitoriaExtracaoError, ProvedorPausadoError, type PausaProvedor } from "@/lib/erros";
import { extrairPedidoUmaVez } from "@/lib/extrair-pedido";
import { getProvedor } from "@/lib/provedores";
import {
  finalizarTrabalho, MAX_TENTATIVAS_TRABALHO, pausarProvedorPorTrabalho, reservarTrabalho,
  type ConclusaoTrabalho, type TrabalhoReservado,
} from "./repositorio";

type ResultadoExtracaoFila = ConclusaoTrabalho | { estado: "provedor_pausado"; pausa: PausaProvedor };

async function extrairParaFila({ texto, tentativas }: TrabalhoReservado): Promise<ResultadoExtracaoFila> {
  try {
    const { pedido } = await extrairPedidoUmaVez(texto, AbortSignal.timeout(110_000));
    if (pedido.itens.some(({ nome }) => buscarPrecoCentavos(nome) === null)) {
      return { estado: "falha", motivo: "item_fora_do_cardapio" };
    }
    return { estado: "concluido", pedido };
  } catch (erro) {
    if (erro instanceof ProvedorPausadoError) return { estado: "provedor_pausado", pausa: erro.pausa };

    if (erro instanceof FalhaTransitoriaExtracaoError) {
      if (tentativas >= MAX_TENTATIVAS_TRABALHO) return { estado: "falha", motivo: "tentativas_esgotadas" };

      const minimoMs = Math.max(2_000 * 2 ** (tentativas - 1), erro.esperaMinimaMs);
      const variacaoMs = Math.floor(Math.random() * Math.min(minimoMs / 4, 1_000));
      return { estado: "pendente", atrasoMs: minimoMs + variacaoMs };
    }
    return { estado: "falha", motivo: "extracao" };
  }
}

export async function processarUmTrabalho() {
  const { nome: provedor } = getProvedor();
  const trabalho = await reservarTrabalho(provedor);
  if (!trabalho) return { estado: "fila_vazia" } as const;

  const conclusao = await extrairParaFila(trabalho);
  if (conclusao.estado === "provedor_pausado") {
    const pausado = await pausarProvedorPorTrabalho(trabalho, provedor, conclusao.pausa);
    if (!pausado) return { idTrabalho: trabalho.id, estado: "reserva_perdida" };
    return { idTrabalho: trabalho.id, estado: "provedor_pausado", provedor, motivo: conclusao.pausa.motivo };
  }

  const salvo = await finalizarTrabalho(trabalho, conclusao);
  return { idTrabalho: trabalho.id, estado: salvo ? conclusao.estado : "reserva_perdida" };
}
