import { afterEach, describe, expect, it, vi } from "vitest";
import { FalhaTransitoriaExtracaoError, ProvedorPausadoError } from "@/lib/erros";
import { extrairPedidoUmaVez } from "@/lib/extrair-pedido";
import { pedidoSchema } from "@/schemas/pedido";
import { processarUmTrabalho } from "./processar";
import { finalizarTrabalho, pausarProvedorPorTrabalho, reservarTrabalho } from "./repositorio";

vi.mock("@/lib/extrair-pedido", () => ({ extrairPedidoUmaVez: vi.fn() }));
vi.mock("@/lib/provedores", () => ({ getProvedor: () => ({ nome: "gemini" }) }));
vi.mock("./repositorio", async (importarOriginal) => ({
  ...await importarOriginal<typeof import("./repositorio")>(),
  reservarTrabalho: vi.fn(),
  finalizarTrabalho: vi.fn(),
  pausarProvedorPorTrabalho: vi.fn(),
}));

const trabalho = { id: "trabalho-1", texto: "Quero 1 x-burger", token: "reserva-1", tentativas: 1 };
const pedido = pedidoSchema.parse({ itens: [{ nome: "x-burger", quantidade: 1 }] });

describe("processarUmTrabalho", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it("encerra quando não há trabalho disponível", async () => {
    vi.mocked(reservarTrabalho).mockResolvedValue(null);

    await expect(processarUmTrabalho()).resolves.toEqual({ estado: "fila_vazia" });
    expect(reservarTrabalho).toHaveBeenCalledExactlyOnceWith("gemini");
    expect(extrairPedidoUmaVez).not.toHaveBeenCalled();
    expect(finalizarTrabalho).not.toHaveBeenCalled();
  });

  it("conclui o trabalho reservado com o pedido extraído", async () => {
    vi.mocked(reservarTrabalho).mockResolvedValue(trabalho);
    vi.mocked(extrairPedidoUmaVez).mockResolvedValue({ pedido, uso: null });
    vi.mocked(finalizarTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "concluido" });
    expect(extrairPedidoUmaVez).toHaveBeenCalledExactlyOnceWith(trabalho.texto, expect.any(AbortSignal));
    expect(finalizarTrabalho).toHaveBeenCalledExactlyOnceWith(trabalho, { estado: "concluido", pedido });
  });

  it("marca falha quando o resultado tem um item fora do cardápio", async () => {
    const pedidoInvalido = pedidoSchema.parse({ itens: [{ nome: "vitamina" }] });
    vi.mocked(reservarTrabalho).mockResolvedValue(trabalho);
    vi.mocked(extrairPedidoUmaVez).mockResolvedValue({ pedido: pedidoInvalido, uso: null });
    vi.mocked(finalizarTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "falha" });
    expect(finalizarTrabalho).toHaveBeenCalledExactlyOnceWith(trabalho, {
      estado: "falha", motivo: "item_fora_do_cardapio",
    });
  });

  it("registra a falha de extração", async () => {
    vi.mocked(reservarTrabalho).mockResolvedValue(trabalho);
    vi.mocked(extrairPedidoUmaVez).mockRejectedValue(new Error("Pedido inválido"));
    vi.mocked(finalizarTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "falha" });
    expect(finalizarTrabalho).toHaveBeenCalledExactlyOnceWith(trabalho, { estado: "falha", motivo: "extracao" });
  });

  it("informa quando o banco recusou a gravação de uma reserva perdida", async () => {
    vi.mocked(reservarTrabalho).mockResolvedValue(trabalho);
    vi.mocked(extrairPedidoUmaVez).mockResolvedValue({ pedido, uso: null });
    vi.mocked(finalizarTrabalho).mockResolvedValue(false);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "reserva_perdida" });
  });

  it.each([
    { tentativas: 1, esperaMinimaMs: 0, atrasoMs: 2250 },
    { tentativas: 2, esperaMinimaMs: 0, atrasoMs: 4500 },
    { tentativas: 1, esperaMinimaMs: 12_000, atrasoMs: 12_500 },
  ])("reagenda a tentativa $tentativas respeitando a espera mínima de $esperaMinimaMs ms", async ({ tentativas, esperaMinimaMs, atrasoMs }) => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const reserva = { ...trabalho, tentativas };
    vi.mocked(reservarTrabalho).mockResolvedValue(reserva);
    vi.mocked(extrairPedidoUmaVez).mockRejectedValue(new FalhaTransitoriaExtracaoError(esperaMinimaMs));
    vi.mocked(finalizarTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "pendente" });
    expect(finalizarTrabalho).toHaveBeenCalledExactlyOnceWith(reserva, { estado: "pendente", atrasoMs });
  });

  it("encerra o trabalho quando a terceira tentativa falha", async () => {
    const reserva = { ...trabalho, tentativas: 3 };
    vi.mocked(reservarTrabalho).mockResolvedValue(reserva);
    vi.mocked(extrairPedidoUmaVez).mockRejectedValue(new FalhaTransitoriaExtracaoError(0));
    vi.mocked(finalizarTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({ idTrabalho: trabalho.id, estado: "falha" });
    expect(finalizarTrabalho).toHaveBeenCalledExactlyOnceWith(reserva, {
      estado: "falha", motivo: "tentativas_esgotadas",
    });
  });

  it("devolve o trabalho e pausa o provedor em vez de concluir uma tentativa", async () => {
    const pausa = { motivo: "credencial_invalida", esperaMs: null } as const;
    vi.mocked(reservarTrabalho).mockResolvedValue(trabalho);
    vi.mocked(extrairPedidoUmaVez).mockRejectedValue(new ProvedorPausadoError(pausa));
    vi.mocked(pausarProvedorPorTrabalho).mockResolvedValue(true);

    await expect(processarUmTrabalho()).resolves.toEqual({
      idTrabalho: trabalho.id, estado: "provedor_pausado", provedor: "gemini", motivo: "credencial_invalida",
    });
    expect(pausarProvedorPorTrabalho).toHaveBeenCalledExactlyOnceWith(trabalho, "gemini", pausa);
    expect(finalizarTrabalho).not.toHaveBeenCalled();
  });
});
