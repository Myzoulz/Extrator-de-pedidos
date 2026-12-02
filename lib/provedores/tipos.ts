import type { Pedido } from "@/schemas/pedido";
import type { PausaProvedor, ProvedorError } from "@/lib/erros";

export const NOME_TOOL = "registrar_pedido";

export const SYSTEM_PROMPT = `Você extrai pedidos de delivery a partir de uma mensagem em texto livre escrita por um cliente.

Regras:
- Responda SEMPRE chamando a ferramenta "${NOME_TOOL}".
- Copie os valores como o cliente escreveu; não corrija nem reescreva nomes de itens.
- No nome do item, preserve a grafia, o singular ou plural e expressões como "porção de". Exemplo: "2 pizzas de queijo" → nome "pizzas de queijo", quantidade 2.
- Mantenha no nome os ingredientes que descrevem o produto (ex.: "pizza com frango e catupiry"). Use observacao para instruções de preparo pedidas à parte, como "sem cebola" ou "molho extra".
- "2 x-burger" significa quantidade 2. Item sem quantidade conta como 1.
- Mantenha as unidades do mesmo item em uma linha com a quantidade total, mesmo que tenham personalizações diferentes. Em observacao, preserve a indicação de quais ou quantas unidades recebem cada personalização.
- Copie observações já escritas por extenso. Em observacao, escreva "sem" no lugar de "s/" e "com" no lugar de "c/" quando o contexto indicar ingredientes ou personalizações. Preserve os números informados. Se o alcance for ambíguo, preserve a observação original sem inventar quantidades.
- Exemplo: "2 x-burger. Obs: um dos burgers sem cebola" → nome "x-burger", quantidade 2, observacao "um dos burgers sem cebola".
- Exemplo: "3 x-burger: 1 s/ cebola, 2 c/ bacon" → nome "x-burger", quantidade 3, observacao "1 sem cebola, 2 com bacon".
- Só preencha um campo quando a informação aparecer na mensagem; caso contrário use null.
- Quando nenhum ajuste for pedido para um item, use o valor JSON null em observacao. Reserve "nao_informado" exclusivamente para formaPagamento.
- Nunca invente endereço, telefone, nome ou valores.
- "troco para 100" / "pago com 100" => troco = 100.
- formaPagamento: use "cartao" para crédito ou débito; "nao_informado" quando não houver menção.`;

export const DESCRICAO_TOOL =
  "Registra o pedido estruturado extraído da mensagem do cliente. " +
  "Chame esta ferramenta sempre, exatamente uma vez.";

export interface Uso {
  entrada: number;
  saida: number;
}

export interface SaidaProvedor {
  pedido: Pedido;
  uso: Uso | null;
}

/** Contrato que cada provedor de LLM (Anthropic, Gemini, ...) implementa. */
export interface ProvedorExtracao {
  readonly nome: string;
  readonly modelo: string;
  /** Faz uma única chamada à LLM e devolve o pedido já validado. */
  chamar(texto: string, signal?: AbortSignal): Promise<SaidaProvedor>;
  /** true para falhas que valem a pena repetir (timeout, rede, 429, 5xx). */
  ehErroTransitorio(erro: unknown): boolean;
  esperaParaReagendar(erro: unknown): number | null;
  pausaParaFila(erro: unknown): PausaProvedor | null;
  /** Converte um erro desconhecido do provedor em ProvedorError. */
  comoFalha(erro: unknown): ProvedorError;
}
