import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaidaInvalidaError } from "@/lib/erros";
import { criarProvedorAnthropic } from "./anthropic";
import { SYSTEM_PROMPT } from "./tipos";

const { criarMensagem } = vi.hoisted(() => ({ criarMensagem: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: criarMensagem };
  },
}));

describe("criarProvedorAnthropic", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "chave-de-teste");
    vi.stubEnv("ANTHROPIC_MODEL", undefined);
  });

  afterEach(() => {
    criarMensagem.mockReset();
    vi.unstubAllEnvs();
  });

  it("força registrar_pedido e devolve o pedido validado com o uso de tokens", async () => {
    const texto = "Quero um x-burger, pago no pix";
    criarMensagem.mockResolvedValue({
      content: [{
        type: "tool_use",
        name: "registrar_pedido",
        input: { itens: [{ nome: "x-burger" }], formaPagamento: "pix" },
      }],
      usage: { input_tokens: 100, output_tokens: 20 },
    });

    await expect(criarProvedorAnthropic().chamar(texto)).resolves.toMatchObject({
      pedido: {
        itens: [{ nome: "x-burger", quantidade: 1, observacao: null }],
        formaPagamento: "pix",
      },
      uso: { entrada: 100, saida: 20 },
    });
    expect(criarMensagem).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        model: "claude-haiku-5-5",
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: texto }],
        tool_choice: { type: "tool", name: "registrar_pedido" },
        tools: [expect.objectContaining({
          name: "registrar_pedido",
          input_schema: expect.objectContaining({ type: "object" }),
        })],
      }),
      expect.any(Object),
    );
  });

  it.each([
    { caso: "texto sem ferramenta", bloco: { type: "text", text: "Pedido recebido" } },
    { caso: "outra ferramenta", bloco: { type: "tool_use", name: "outra", input: {} } },
  ])("rejeita uma resposta com $caso", async ({ bloco }) => {
    criarMensagem.mockResolvedValue({ content: [bloco] });

    await expect(criarProvedorAnthropic().chamar("Quero um x-burger"))
      .rejects.toThrow(SaidaInvalidaError);
  });

  it("identifica o campo inválido nos argumentos da ferramenta", async () => {
    criarMensagem.mockResolvedValue({
      content: [{
        type: "tool_use",
        name: "registrar_pedido",
        input: { itens: [{ nome: "x-burger", quantidade: 0 }] },
      }],
    });

    await expect(criarProvedorAnthropic().chamar("Quero um x-burger"))
      .rejects.toMatchObject({
        name: "SaidaInvalidaError",
        detalhes: [expect.objectContaining({ path: ["itens", 0, "quantidade"] })],
      });
  });

  it("respeita o modelo escolhido em ANTHROPIC_MODEL", () => {
    vi.stubEnv("ANTHROPIC_MODEL", "claude-haiku-4-5-20251001");

    expect(criarProvedorAnthropic().modelo).toBe("claude-haiku-4-5-20251001");
  });
});
