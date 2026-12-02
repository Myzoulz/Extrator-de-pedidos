import { afterEach, describe, expect, it, vi } from "vitest";
import { ProvedorError, SaidaInvalidaError } from "@/lib/erros";
import { extrairPedido } from "@/lib/extrair-pedido";
import { pedidoSchema } from "@/schemas/pedido";
import { PATCH, POST } from "./route";

vi.mock("@/lib/extrair-pedido", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/extrair-pedido")>(),
  extrairPedido: vi.fn(),
}));

function criarRequisicao(body: string, method = "POST") {
  return new Request("http://localhost/api/extract", {
    method,
    headers: { "Content-Type": "application/json" },
    body,
  });
}

describe("POST /api/extract", () => {
  afterEach(() => {
    vi.mocked(extrairPedido).mockReset();
  });

  it.each([
    { corpo: "{", mensagem: "Corpo da requisição não é um JSON válido." },
    { corpo: JSON.stringify({ texto: "   " }), mensagem: "Envie uma mensagem de pedido." },
  ])("retorna 400 sem extrair quando a entrada é inválida: $mensagem", async ({ corpo, mensagem }) => {
    const resposta = await POST(criarRequisicao(corpo));

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toMatchObject({ erro: mensagem });
    expect(extrairPedido).not.toHaveBeenCalled();
  });

  it("retorna 422 com os detalhes da saída inválida", async () => {
    const texto = "Quero 1 x-burger";
    const falha = new SaidaInvalidaError("A saída não corresponde ao schema do pedido", [{
      code: "invalid_type",
      expected: "number",
      path: ["itens", 0, "quantidade"],
      message: "A quantidade precisa ser um número.",
    }]);
    vi.mocked(extrairPedido).mockRejectedValue(falha);

    const resposta = await POST(criarRequisicao(JSON.stringify({ texto })));

    expect(resposta.status).toBe(422);
    expect(await resposta.json()).toEqual({ erro: falha.message, detalhes: falha.detalhes });
    expect(extrairPedido).toHaveBeenCalledExactlyOnceWith(texto);
  });

  it("rejeita o pedido inteiro quando há um item fora do cardápio", async () => {
    const pedido = pedidoSchema.parse({
      itens: [{ nome: "x-burger", quantidade: 2 }, { nome: "vitamina" }, { nome: "coca lata" }],
    });
    vi.mocked(extrairPedido).mockResolvedValue({ pedido, tentativas: 1, uso: null });

    const resposta = await POST(criarRequisicao(JSON.stringify({ texto: "2 x-burger, uma vitamina e uma coca lata" })));

    expect(resposta.status).toBe(422);
    expect(await resposta.json()).toEqual({
      erro: "Existem itens no pedido que não estão disponíveis no cardápio (vitamina).",
      detalhes: { itensIndisponiveis: ["vitamina"] },
    });
  });

  it("aceita um pedido com todos os itens no cardápio, incluindo grafias cadastradas", async () => {
    const pedido = pedidoSchema.parse({ itens: [{ nome: "x-burguer", quantidade: 2 }, { nome: "coca em lata" }] });
    const resultado = { pedido, tentativas: 1, uso: null };
    vi.mocked(extrairPedido).mockResolvedValue(resultado);

    const resposta = await POST(criarRequisicao(JSON.stringify({ texto: "2 x-burguer e uma coca em lata" })));

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual(resultado);
  });

  it("retorna 422 com uma revisão que inclui o preço da sugestão", async () => {
    const pedido = pedidoSchema.parse({ itens: [{ nome: "xis-burguer", quantidade: 2 }] });
    vi.mocked(extrairPedido).mockResolvedValue({ pedido, tentativas: 1, uso: null });

    const resposta = await POST(criarRequisicao(JSON.stringify({ texto: "2 xis-burguer" })));

    expect(resposta.status).toBe(422);
    const corpo = await resposta.json();
    expect(corpo).not.toHaveProperty("pedido");
    expect(corpo.detalhes.revisao).toEqual({
      pedido,
      pendencias: [{
        indice: 0,
        nome: "xis-burguer",
        sugestao: { nome: "X-burger", precoCentavos: 1890 },
      }],
    });
  });

  it("retorna 502 quando a extração falha por indisponibilidade do provedor", async () => {
    const texto = "Quero 1 x-burger";
    const falha = new ProvedorError("O provedor está indisponível", 503);
    vi.mocked(extrairPedido).mockRejectedValue(falha);

    const resposta = await POST(criarRequisicao(JSON.stringify({ texto })));

    expect(resposta.status).toBe(502);
    expect(await resposta.json()).toEqual({ erro: falha.message });
    expect(extrairPedido).toHaveBeenCalledExactlyOnceWith(texto);
  });
});

describe("PATCH /api/extract", () => {
  afterEach(() => {
    vi.mocked(extrairPedido).mockReset();
  });

  const pedido = pedidoSchema.parse({
    itens: [{ nome: "xis-burguer", quantidade: 2, observacao: "um sem cebola" }, { nome: "coca lata" }],
    formaPagamento: "dinheiro",
    troco: 50,
  });

  it("confirma a sugestão preservando quantidade, observação e pagamento sem chamar a LLM", async () => {
    const resposta = await PATCH(criarRequisicao(JSON.stringify({ pedido }), "PATCH"));

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      pedido: { ...pedido, itens: [{ ...pedido.itens[0], nome: "X-burger" }, pedido.itens[1]] },
    });
    expect(extrairPedido).not.toHaveBeenCalled();
  });

  it("rejeita a confirmação se ainda houver item sem sugestão segura", async () => {
    const itens = [...pedido.itens, { nome: "vitamina", quantidade: 1, observacao: null }];
    const resposta = await PATCH(criarRequisicao(JSON.stringify({ pedido: { ...pedido, itens } }), "PATCH"));

    expect(resposta.status).toBe(422);
    const corpo = await resposta.json();
    expect(corpo).not.toHaveProperty("pedido");
    expect(corpo.detalhes.itensIndisponiveis).toContain("vitamina");
    expect(extrairPedido).not.toHaveBeenCalled();
  });
});
