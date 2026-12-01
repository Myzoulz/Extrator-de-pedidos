import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EntradaInvalidaError,
  ProvedorError,
  SaidaInvalidaError,
  extrairPedido,
} from "@/lib/extrair-pedido";
import { getProvedor, type ProvedorExtracao } from "@/lib/provedores";
import { pedidoSchema } from "@/schemas/pedido";

vi.mock("@/lib/provedores", () => ({ getProvedor: vi.fn() }));

afterEach(() => {
  vi.mocked(getProvedor).mockReset();
});

describe("extrairPedido - validação de entrada", () => {
  it("rejeita mensagem vazia antes de chamar a API", async () => {
    await expect(extrairPedido("   ")).rejects.toBeInstanceOf(EntradaInvalidaError);
  });

  it("rejeita mensagem longa demais", async () => {
    await expect(extrairPedido("a".repeat(4001))).rejects.toBeInstanceOf(
      EntradaInvalidaError,
    );
  });
});

describe("extrairPedido - nova tentativa", () => {
  it("retorna o pedido na segunda tentativa após um timeout transitório", async () => {
    const texto = "Quero 1 x-burger, pago no pix";
    const pedido = pedidoSchema.parse({ itens: [{ nome: "x-burger" }], formaPagamento: "pix" });
    const uso = { entrada: 100, saida: 20 };
    const timeout = new DOMException("Tempo de resposta excedido", "TimeoutError");
    const chamar = vi.fn<ProvedorExtracao["chamar"]>()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce({ pedido, uso });

    vi.mocked(getProvedor).mockReturnValue({
      nome: "simulado",
      modelo: "simulado",
      chamar,
      ehErroTransitorio: (erro) => erro === timeout,
      comoFalha: vi.fn(),
    });

    await expect(extrairPedido(texto)).resolves.toEqual({ pedido, tentativas: 2, uso });
    expect(chamar).toHaveBeenCalledTimes(2);
  });

  it("devolve a falha do segundo timeout após esgotar as tentativas", async () => {
    const primeiroTimeout = new DOMException("Timeout na primeira chamada", "TimeoutError");
    const segundoTimeout = new DOMException("Timeout na segunda chamada", "TimeoutError");
    const falhaFinal = new ProvedorError("Tempo de resposta do provedor excedido");
    const chamar = vi.fn<ProvedorExtracao["chamar"]>()
      .mockRejectedValueOnce(primeiroTimeout)
      .mockRejectedValue(segundoTimeout);
    const comoFalha = vi.fn().mockReturnValue(falhaFinal);

    vi.mocked(getProvedor).mockReturnValue({
      nome: "simulado",
      modelo: "simulado",
      chamar,
      ehErroTransitorio: (erro) => erro === primeiroTimeout || erro === segundoTimeout,
      comoFalha,
    });

    await expect(extrairPedido("Quero 1 x-burger")).rejects.toBe(falhaFinal);
    expect(chamar).toHaveBeenCalledTimes(2);
    expect(comoFalha).toHaveBeenCalledExactlyOnceWith(segundoTimeout);
  });

  it("propaga a saída inválida na primeira tentativa", async () => {
    const saidaInvalida = new SaidaInvalidaError("A saída não corresponde ao schema do pedido");
    const chamar = vi.fn<ProvedorExtracao["chamar"]>().mockRejectedValue(saidaInvalida);
    const ehErroTransitorio = vi.fn();
    const comoFalha = vi.fn();

    vi.mocked(getProvedor).mockReturnValue({
      nome: "simulado",
      modelo: "simulado",
      chamar,
      ehErroTransitorio,
      comoFalha,
    });

    await expect(extrairPedido("Quero 1 x-burger")).rejects.toBe(saidaInvalida);
    expect(chamar).toHaveBeenCalledTimes(1);
    expect(ehErroTransitorio).not.toHaveBeenCalled();
    expect(comoFalha).not.toHaveBeenCalled();
  });
});
