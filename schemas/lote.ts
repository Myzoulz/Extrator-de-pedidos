import { z } from "zod";

function textoValido(maximo: number) {
  return z.string().trim().min(1).max(maximo).refine(
    (valor) => !valor.includes("\0"),
    "O texto não pode conter caracteres nulos.",
  );
}

export const loteEntradaSchema = z.object({
  origem: textoValido(100),
  mensagens: z.array(z.object({
    idMensagem: textoValido(255),
    texto: textoValido(4000),
  })).min(1).max(100),
});

export type LoteEntrada = z.infer<typeof loteEntradaSchema>;
