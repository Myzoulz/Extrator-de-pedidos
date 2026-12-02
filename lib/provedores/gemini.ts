import { ApiError, FunctionCallingConfigMode, GoogleGenAI } from "@google/genai";
import { pedidoSchema } from "@/schemas/pedido";
import { CredencialProvedorError, ProvedorError, SaidaInvalidaError } from "@/lib/erros";
import { schemaDaToolGemini } from "./schema-json";
import {
  DESCRICAO_TOOL,
  NOME_TOOL,
  SYSTEM_PROMPT,
  type ProvedorExtracao,
  type SaidaProvedor,
} from "./tipos";

const TIMEOUT_MS = Number(process.env.EXTRACT_TIMEOUT_MS ?? 20_000);
const COTA_DIARIA = /per[\s_-]*day|daily|\brpd\b/i;

/** Lê o `retryDelay` (em segundos) que o Google devolve dentro do 429. */
function segundosDeRetry(mensagem: string): number | null {
  const m = mensagem.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  const segundos = m ? Number(m[1]) : NaN;
  return Number.isFinite(segundos) ? segundos : null;
}

export function criarProvedorGemini(): ProvedorExtracao {
  const modelo = process.env.GEMINI_MODEL ?? "gemini-flash-lite-latest";
  let cliente: GoogleGenAI | null = null;

  function getCliente(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new CredencialProvedorError(
        "GEMINI_API_KEY não configurada. Defina a variável no .env.local.",
      );
    }
    if (!cliente) {
      cliente = new GoogleGenAI({ apiKey });
    }
    return cliente;
  }

  return {
    nome: "gemini",
    modelo,

    async chamar(texto, signal): Promise<SaidaProvedor> {
      const ai = getCliente();

      const resposta = await ai.models.generateContent({
        model: modelo,
        contents: texto,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [
            {
              functionDeclarations: [
                {
                  name: NOME_TOOL,
                  description: DESCRICAO_TOOL,
                  parametersJsonSchema: schemaDaToolGemini(),
                },
              ],
            },
          ],
          toolConfig: {
            functionCallingConfig: {
              mode: FunctionCallingConfigMode.ANY,
              allowedFunctionNames: [NOME_TOOL],
            },
          },
          httpOptions: { timeout: TIMEOUT_MS },
          abortSignal: signal,
        },
      });

      const chamada = resposta.functionCalls?.[0];
      if (!chamada) {
        throw new SaidaInvalidaError(
          "O modelo não retornou a chamada da ferramenta de pedido.",
        );
      }

      const validado = pedidoSchema.safeParse(chamada.args);
      if (!validado.success) {
        throw new SaidaInvalidaError(
          "A saída do modelo não corresponde ao schema do pedido.",
          validado.error.issues,
        );
      }

      const uso = resposta.usageMetadata;
      return {
        pedido: validado.data,
        uso: uso
          ? {
              entrada: uso.promptTokenCount ?? 0,
              saida: uso.candidatesTokenCount ?? 0,
            }
          : null,
      };
    },

    ehErroTransitorio(erro) {
      if (erro instanceof ProvedorError) return false;
      if (erro instanceof ApiError) {
        if (erro.status === 429) {
          // Só repete se o próprio Google disser que é uma espera curta.
          // No free tier o limite é diário (20/dia por modelo) e repetir na
          // hora só queima cota sem conseguir voltar a responder.
          const espera = segundosDeRetry(erro.message);
          return espera === null ? false : espera <= 10;
        }
        return erro.status === undefined || erro.status >= 500;
      }
      // erros de rede/fetch não têm status
      return erro instanceof Error;
    },

    esperaParaReagendar(erro) {
      if (erro instanceof ApiError && erro.status === 408) return 0;
      if (!(erro instanceof ApiError) || erro.status !== 429) {
        return this.ehErroTransitorio(erro) ? 0 : null;
      }

      if (COTA_DIARIA.test(erro.message)) return null;

      const segundos = segundosDeRetry(erro.message);
      const limiteCurto = /per[\s_-]*(minute|second)|\b(rpm|tpm)\b/i.test(erro.message);
      if (!limiteCurto && (segundos === null || segundos > 60)) return null;

      const espera = Math.ceil((segundos ?? 0) * 1000);
      return Number.isSafeInteger(espera) ? espera : null;
    },

    pausaParaFila(erro) {
      if (erro instanceof CredencialProvedorError || (erro instanceof ApiError && (
        erro.status === 401 || erro.status === 403 ||
        (erro.status === 400 && /API_KEY_INVALID|API_KEY_EXPIRED|API key not valid/i.test(erro.message))
      ))) {
        return { motivo: "credencial_invalida", esperaMs: null };
      }

      if (!(erro instanceof ApiError) || erro.status !== 429 || !COTA_DIARIA.test(erro.message)) return null;

      const esperaMs = Math.ceil((segundosDeRetry(erro.message) ?? 86_400) * 1_000);
      return { motivo: "cota_diaria", esperaMs: Number.isSafeInteger(esperaMs) ? Math.max(1_000, esperaMs) : 86_400_000 };
    },

    comoFalha(erro) {
      if (erro instanceof ProvedorError) return erro;
      if (erro instanceof ApiError) {
        return new ProvedorError(
          `Falha na API do Gemini (${erro.status}): ${erro.message}`,
          erro.status,
        );
      }
      return new ProvedorError(
        `Não foi possível extrair o pedido (gemini): ${
          erro instanceof Error ? erro.message : String(erro)
        }`,
      );
    },
  };
}
