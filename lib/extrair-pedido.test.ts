import { afterEach, describe, expect, it, vi } from "vitest";
import { FalhaTransitoriaExtracaoError, ProvedorPausadoError } from "@/lib/erros";
import {
  EntradaInvalidaError,
  ProvedorError,
  SaidaInvalidaError,
  extrairPedido,
  extrairPedidoUmaVez,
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
      esperaParaReagendar: () => null,
      pausaParaFila: () => null,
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
      esperaParaReagendar: () => null,
      pausaParaFila: () => null,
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
      esperaParaReagendar: () => null,
      pausaParaFila: () => null,
      comoFalha,
    });

    await expect(extrairPedido("Quero 1 x-burger")).rejects.toBe(saidaInvalida);
    expect(chamar).toHaveBeenCalledTimes(1);
    expect(ehErroTransitorio).not.toHaveBeenCalled();
    expect(comoFalha).not.toHaveBeenCalled();
  });
});

it("entrega a espera do provedor à fila após uma única chamada", async () => {
  const timeout = new Error("Limite por minuto");
  const chamar = vi.fn<ProvedorExtracao["chamar"]>().mockRejectedValue(timeout);
  const esperaParaReagendar = vi.fn().mockReturnValue(12_500);
  vi.mocked(getProvedor).mockReturnValue({
    nome: "simulado",
    modelo: "simulado",
    chamar,
    ehErroTransitorio: vi.fn(),
    esperaParaReagendar,
    pausaParaFila: () => null,
    comoFalha: vi.fn(),
  });

  const signal = new AbortController().signal;
  await expect(extrairPedidoUmaVez("Quero um x-burger", signal))
    .rejects.toEqual(new FalhaTransitoriaExtracaoError(12_500));
  expect(chamar).toHaveBeenCalledExactlyOnceWith("Quero um x-burger", signal);
  expect(esperaParaReagendar).toHaveBeenCalledExactlyOnceWith(timeout);
});

it("prioriza a pausa do provedor sobre um reagendamento individual", async () => {
  const erro = new Error("Cota diária esgotada");
  const pausa = { motivo: "cota_diaria", esperaMs: 5_000 } as const;
  const chamar = vi.fn().mockRejectedValue(erro);
  const esperaParaReagendar = vi.fn();
  vi.mocked(getProvedor).mockReturnValue({
    nome: "simulado",
    modelo: "simulado",
    chamar,
    pausaParaFila: () => pausa,
    esperaParaReagendar,
    ehErroTransitorio: vi.fn(),
    comoFalha: vi.fn(),
  });

  await expect(extrairPedidoUmaVez("Quero um x-burger", new AbortController().signal))
    .rejects.toEqual(new ProvedorPausadoError(pausa));
  expect(chamar).toHaveBeenCalledTimes(1);
  expect(esperaParaReagendar).not.toHaveBeenCalled();
});
