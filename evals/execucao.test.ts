import { createHash } from "node:crypto";
import { setTimeout as aguardar } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extrairPedido } from "@/lib/extrair-pedido";
import { SYSTEM_PROMPT } from "@/lib/provedores";
import { pedidoSchema } from "@/schemas/pedido";
import casos from "./casos.json";
import { rodarEvals } from "./rodar";

vi.mock("@/lib/extrair-pedido", () => ({ extrairPedido: vi.fn() }));
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));
vi.mock("@/lib/provedores", async (importarOriginal) => ({
  ...await importarOriginal<typeof import("@/lib/provedores")>(),
  getProvedor: () => ({ nome: "simulado", modelo: "modelo-teste" }),
}));
vi.mock("./casos.json", () => ({
  default: [
    { id: "falha", entrada: "Falha simulada", esperado: { cliente: null } },
    { id: "divergencia", entrada: "Quero um x-burger", esperado: { itens: [{ nome: "x-burger" }] } },
    { id: "correto", entrada: "Pago no pix", esperado: { formaPagamento: "pix" } },
  ],
}));

describe("rodarEvals", () => {
  afterEach(() => {
    vi.mocked(extrairPedido).mockReset();
    vi.mocked(aguardar).mockReset();
  });

  it("aguarda apenas entre os casos quando há intervalo configurado", async () => {
    const eventos: (string | number)[] = [];
    vi.mocked(aguardar).mockImplementation(async (intervalo) => {
      eventos.push(intervalo ?? 0);
    });
    vi.mocked(extrairPedido).mockImplementation(async (texto) => {
      eventos.push(texto);
      return { pedido: pedidoSchema.parse({}), tentativas: 1, uso: null };
    });

    await rodarEvals({ intervaloMs: 4_500 });

    expect(eventos).toEqual(["Falha simulada", 4_500, "Quero um x-burger", 4_500, "Pago no pix"]);
  });

  it("registra o timeout fora das métricas e compara os pedidos extraídos", async () => {
    vi.mocked(extrairPedido)
      .mockRejectedValueOnce(new Error("Timeout"))
      .mockResolvedValueOnce({ pedido: pedidoSchema.parse({ itens: [{ nome: "batata frita" }] }), tentativas: 1, uso: null })
      .mockResolvedValueOnce({ pedido: pedidoSchema.parse({ formaPagamento: "pix" }), tentativas: 1, uso: null });

    const relatorio = await rodarEvals();

    expect(relatorio).toMatchObject({
      totalCasos: 3,
      casosComparados: 2,
      falhasExtracao: 1,
      casosCompletos: 1,
      totalComparacoes: 2,
      totalAcertos: 1,
      acertoGeral: 0.5,
    });
    expect(relatorio.casos[0]).toEqual({ id: "falha", erro: "Timeout", comparacoes: [] });
    expect(relatorio.porCampo.map(({ campo }) => campo)).toEqual(["formaPagamento", "itens"]);
    expect(relatorio.texto).toContain("Falhas de extração: 1/3");
    expect(relatorio.texto).toContain("- divergencia: itens");
    expect(relatorio.casos[1].divergenciaItens).toEqual({
      esperados: [{ nome: "x-burger" }],
      obtidos: [{ nome: "batata frita", quantidade: 1, observacao: null }],
    });
    expect(relatorio.texto).toContain('Itens esperados: [{"nome":"x-burger"}]');
    expect(relatorio.texto).toContain('Itens extraídos: [{"nome":"batata frita","quantidade":1,"observacao":null}]');
  });

  it("registra a configuração, a versão do comparador e os hashes da execução", async () => {
    vi.mocked(extrairPedido).mockResolvedValue({ pedido: pedidoSchema.parse({}), tentativas: 1, uso: null });

    const relatorio = await rodarEvals();
    const promptSha256 = createHash("sha256").update(SYSTEM_PROMPT).digest("hex");
    const casosSha256 = createHash("sha256").update(JSON.stringify(casos)).digest("hex");

    expect(relatorio.metadados).toEqual({
      provedor: "simulado",
      modeloConfigurado: "modelo-teste",
      promptSha256,
      versaoComparador: 1,
      casosSha256,
    });
    expect(relatorio.texto).toContain("Provedor: simulado");
    expect(relatorio.texto).toContain("Modelo configurado: modelo-teste");
    expect(relatorio.texto).toContain("Versão do comparador: 1");
    expect(relatorio.texto).toContain(`Prompt (SHA-256): ${promptSha256}`);
    expect(relatorio.texto).toContain(`Casos (SHA-256): ${casosSha256}`);
  });

  it("reexecuta somente o caso selecionado e identifica o subconjunto no relatório", async () => {
    vi.mocked(extrairPedido).mockResolvedValue({ pedido: pedidoSchema.parse({ formaPagamento: "pix" }), tentativas: 1, uso: null });

    const relatorio = await rodarEvals({ idCaso: "correto" });

    expect(extrairPedido).toHaveBeenCalledExactlyOnceWith("Pago no pix");
    expect(relatorio.casos.map(({ id }) => id)).toEqual(["correto"]);
    expect(relatorio.metadados.casosSha256).toBe(createHash("sha256")
      .update(JSON.stringify(casos.filter(({ id }) => id === "correto")))
      .digest("hex"));
  });

  it("rejeita um ID desconhecido antes de iniciar a extração", async () => {
    await expect(rodarEvals({ idCaso: "desconhecido" })).rejects.toThrow("Nenhum caso de avaliação encontrado");
    expect(extrairPedido).not.toHaveBeenCalled();
  });

  it("indica que não há acurácia quando nenhum pedido é extraído", async () => {
    vi.mocked(extrairPedido).mockRejectedValue(new Error("Timeout"));

    const relatorio = await rodarEvals();

    expect(relatorio).toMatchObject({
      casosComparados: 0,
      falhasExtracao: 3,
      casosCompletos: 0,
      totalComparacoes: 0,
      acertoGeral: null,
      porCampo: [],
    });
    expect(relatorio.texto).toContain("Sem extrações para comparar.");
    expect(relatorio.texto).not.toContain("100.0%");
  });
});
