import { afterEach, describe, expect, it, vi } from "vitest";
import { consultarLote } from "@/lib/lotes/repositorio";
import { pedidoSchema } from "@/schemas/pedido";
import { GET } from "./route";

vi.mock("@/lib/lotes/repositorio", () => ({ consultarLote: vi.fn() }));

const loteId = "1e98a67b-bee0-4dee-84cc-bb1139e14635";

function consultar(id: string) {
  return GET(new Request(`http://localhost/api/lotes/${id}`), { params: Promise.resolve({ id }) });
}

describe("GET /api/lotes/[id]", () => {
  afterEach(() => {
    vi.mocked(consultarLote).mockReset();
  });

  it("rejeita um identificador inválido antes de acessar o banco", async () => {
    const resposta = await consultar("id-invalido");

    expect(resposta.status).toBe(400);
    expect(consultarLote).not.toHaveBeenCalled();
  });

  it("retorna 404 para um lote inexistente", async () => {
    vi.mocked(consultarLote).mockResolvedValue(null);

    const resposta = await consultar(loteId);

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({ erro: "Lote não encontrado." });
  });

  it("retorna os estados e o pedido salvo de cada mensagem sem cache", async () => {
    const pedido = pedidoSchema.parse({
      itens: [{ nome: "x-burger", quantidade: 2, observacao: "um sem cebola" }],
      formaPagamento: "pix",
    });
    const lote = {
      id: loteId,
      criadoEm: new Date("2026-12-02T01:00:00.000Z"),
      mensagens: [
        {
          trabalhoId: "d2aed57a-54a1-4c5f-8933-f4fd9ca0a764",
          idMensagem: "msg-1",
          origem: "teste",
          estado: "pendente" as const,
          pedido: null,
          tentativas: 1,
          proximaTentativaEm: "2026-12-02T01:00:05Z",
        },
        {
          trabalhoId: "74bf1a14-38a1-465f-86d1-a8375c02b7bd",
          idMensagem: "msg-2",
          origem: "teste",
          estado: "concluido" as const,
          pedido,
          tentativas: 2,
          proximaTentativaEm: null,
        },
      ],
      totalMensagens: 2,
      porEstado: { pendente: 1, processando: 0, concluido: 1, falha: 0 },
    };
    vi.mocked(consultarLote).mockResolvedValue(lote);

    const resposta = await consultar(loteId);

    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("cache-control")).toBe("no-store");
    expect(await resposta.json()).toEqual({ ...lote, criadoEm: lote.criadoEm.toISOString() });
    expect(consultarLote).toHaveBeenCalledExactlyOnceWith(loteId);
  });
});
