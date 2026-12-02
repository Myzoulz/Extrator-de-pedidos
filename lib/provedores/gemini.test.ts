import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";
import { ProvedorError } from "@/lib/erros";
import { criarProvedorGemini } from "./gemini";

const p = criarProvedorGemini();

describe("gemini: ehErroTransitorio", () => {
  it("não repete o 429 de cota diária (retryDelay longo)", () => {
    const erro = new ApiError({
      status: 429,
      message:
        '{"error":{"code":429,"message":"quota","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"28966s"}]}}',
    });
    expect(p.ehErroTransitorio(erro)).toBe(false);
  });

  it("repete o 429 de limite de rajada (retryDelay curto)", () => {
    const erro = new ApiError({
      status: 429,
      message: '{"error":{"code":429,"details":[{"retryDelay":"5s"}]}}',
    });
    expect(p.ehErroTransitorio(erro)).toBe(true);
  });

  it("repete erro 5xx e timeout", () => {
    expect(p.ehErroTransitorio(new ApiError({ status: 503, message: "x" }))).toBe(
      true,
    );
    expect(p.ehErroTransitorio(new TypeError("timeout"))).toBe(true);
  });

  it("não repete 4xx de requisição inválida", () => {
    expect(p.ehErroTransitorio(new ApiError({ status: 404, message: "x" }))).toBe(
      false,
    );
    expect(p.ehErroTransitorio(new ProvedorError("falta chave"))).toBe(false);
  });

  it("comoFalha preserva o status", () => {
    const falha = p.comoFalha(new ApiError({ status: 500, message: "boom" }));
    expect(falha).toBeInstanceOf(ProvedorError);
    expect(falha.status).toBe(500);
    expect(falha.message).toContain("500");
  });
});

describe("gemini: pausaParaFila", () => {
  it("usa o horário informado para a cota diária", () => {
    const erro = new ApiError({
      status: 429,
      message: '{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"},{"retryDelay":"34.5s"}]}',
    });

    expect(p.pausaParaFila(erro)).toEqual({ motivo: "cota_diaria", esperaMs: 34_500 });
  });

  it("espera 24 horas quando a cota diária não informa o prazo", () => {
    const erro = new ApiError({ status: 429, message: "Daily quota exceeded" });

    expect(p.pausaParaFila(erro)).toEqual({ motivo: "cota_diaria", esperaMs: 86_400_000 });
  });

  it("pausa para chave inválida sem confundir com outro erro 400", () => {
    const invalida = new ApiError({ status: 400, message: '{"reason":"API_KEY_INVALID"}' });
    const formato = new ApiError({ status: 400, message: "Invalid request schema" });

    expect(p.pausaParaFila(invalida)).toEqual({ motivo: "credencial_invalida", esperaMs: null });
    expect(p.pausaParaFila(formato)).toBeNull();
    expect(p.pausaParaFila(new ApiError({ status: 429, message: "Requests per minute limit exceeded" }))).toBeNull();
  });
});

describe("gemini: esperaParaReagendar", () => {
  it("respeita retryDelay fracionário de um limite de rajada", () => {
    const erro = new ApiError({ status: 429, message: '{"error":{"details":[{"retryDelay": "12.5s"}]}}' });

    expect(p.esperaParaReagendar(erro)).toBe(12_500);
  });

  it("trata uma cota diária como definitiva mesmo com retryDelay curto", () => {
    const erro = new ApiError({
      status: 429,
      message: '{"error":{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"},{"retryDelay":"3s"}]}}',
    });

    expect(p.esperaParaReagendar(erro)).toBeNull();
  });
});
