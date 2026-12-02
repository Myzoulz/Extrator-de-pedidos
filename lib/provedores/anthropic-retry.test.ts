import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { criarProvedorAnthropic } from "./anthropic";

describe("anthropic: esperaParaReagendar", () => {
  const provedor = criarProvedorAnthropic();

  it("usa a espera em segundos informada no Retry-After", () => {
    const erro = new Anthropic.APIError(429, undefined, "Limite temporário", new Headers({ "retry-after": "25" }));

    expect(provedor.esperaParaReagendar(erro)).toBe(25_000);
  });

  it("respeita a indicação de não repetir a chamada", () => {
    const erro = new Anthropic.APIError(503, undefined, "Falha definitiva", new Headers({ "x-should-retry": "false" }));

    expect(provedor.esperaParaReagendar(erro)).toBeNull();
  });

  it("reagenda timeouts sem instrução de espera", () => {
    expect(provedor.esperaParaReagendar(new Anthropic.APIConnectionTimeoutError({}))).toBe(0);
  });

  it.each([401, 403])("pausa a fila diante do erro de acesso %s", (status) => {
    const erro = new Anthropic.APIError(status, undefined, "Acesso recusado", new Headers());

    expect(provedor.pausaParaFila(erro)).toEqual({ motivo: "credencial_invalida", esperaMs: null });
  });
});
