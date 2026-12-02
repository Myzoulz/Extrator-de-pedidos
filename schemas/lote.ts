import { z } from "zod";

function textoValido(maximo: number) {
  return z.string().trim().min(1).max(maximo).refine(
    (valor) => !valor.includes("\0"),
    "O texto não pode conter caracteres nulos.",
  );
}

export const chaveMensagemSchema = z.object({
  origem: textoValido(100),
  idMensagem: textoValido(255),
});

export const loteEntradaSchema = z.object({
  origem: chaveMensagemSchema.shape.origem,
  mensagens: z.array(z.object({
    idMensagem: chaveMensagemSchema.shape.idMensagem,
    texto: textoValido(4000),
  })).min(1).max(100),
});

export type LoteEntrada = z.infer<typeof loteEntradaSchema>;
export type ChaveMensagem = z.infer<typeof chaveMensagemSchema>;
