import { describe, expect, it } from "vitest";
import { getProvedor } from "@/lib/provedores";
import { rodarEvals } from "./rodar";

const provedor = getProvedor().nome;
const temChave =
  provedor === "gemini"
    ? Boolean(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY)
    : Boolean(process.env.ANTHROPIC_API_KEY);

describe.skipIf(!temChave)("avaliação do extrator de pedidos", () => {
  it(
    "roda a suíte de casos e imprime o % de acerto",
    async () => {
      const relatorio = await rodarEvals({
        intervaloMs: provedor === "gemini" ? 4_500 : 0,
        idCaso: process.env.EVAL_CASO,
      });
      console.log(relatorio.texto);
      expect(relatorio.totalCasos).toBeGreaterThan(0);
      expect(relatorio.casosComparados, "Nenhuma extração pôde ser avaliada.").toBeGreaterThan(0);
    },
    10 * 60_000,
  );
});
