import { afterEach, describe, expect, it, vi } from "vitest";
import { ProvedorError, SaidaInvalidaError } from "@/lib/erros";
import { extrairPedido } from "@/lib/extrair-pedido";
import { POST } from "./route";

vi.mock("@/lib/extrair-pedido", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/extrair-pedido")>(),
  extrairPedido: vi.fn(),
}));

function criarRequisicao(body: string) {
  return new Request("http://localhost/api/extract", {
    method: "POST",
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
