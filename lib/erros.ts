import type { z } from "zod";

/** Erro de dado de entrada (mensagem vazia/inválida). */
export class EntradaInvalidaError extends Error {}

/** A LLM respondeu, mas a saída não bateu com o schema do pedido. */
export class SaidaInvalidaError extends Error {
  constructor(
    message: string,
    readonly detalhes: z.ZodIssue[] = [],
  ) {
    super(message);
    this.name = "SaidaInvalidaError";
  }
}

/** Falha do provedor (configuração ausente, rede, 429, 5xx). */
export class ProvedorError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ProvedorError";
  }
}

export class FalhaTransitoriaExtracaoError extends Error {
  constructor(readonly esperaMinimaMs: number) {
    super("Falha temporária na extração.");
    this.name = "FalhaTransitoriaExtracaoError";
  }
}

export type PausaProvedor =
  | { motivo: "cota_diaria"; esperaMs: number }
  | { motivo: "credencial_invalida"; esperaMs: null };

export class CredencialProvedorError extends ProvedorError {}

export class ProvedorPausadoError extends Error {
  constructor(readonly pausa: PausaProvedor) {
    super("O provedor precisa ser pausado.");
    this.name = "ProvedorPausadoError";
  }
}
