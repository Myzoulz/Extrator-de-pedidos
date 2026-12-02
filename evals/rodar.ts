import { createHash } from "node:crypto";
import { setTimeout as aguardar } from "node:timers/promises";
import casosJson from "./casos.json";
import { type Endereco, type Pedido } from "@/schemas/pedido";
import { extrairPedido } from "@/lib/extrair-pedido";
import { getProvedor, SYSTEM_PROMPT } from "@/lib/provedores";

interface ItemEsperado {
  nome: string;
  quantidade?: number;
  observacao?: string | null;
}

interface PedidoEsperado {
  cliente?: string | null;
  telefone?: string | null;
  observacoes?: string | null;
  endereco?: Partial<Endereco>;
  itens?: ItemEsperado[];
  formaPagamento?: Pedido["formaPagamento"];
  troco?: number | null;
}

interface Caso {
  id: string;
  entrada: string;
  esperado: PedidoEsperado;
}

const CASOS = casosJson as Caso[];
const VERSAO_COMPARADOR = 1;

function sha256(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

const CAMPOS_ENDERECO = [
  "rua",
  "numero",
  "complemento",
  "bairro",
  "cidade",
  "referencia",
] as const;

export function normalizar(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function iguais(esperado: string | null, obtido: string | null | undefined): boolean {
  if (esperado === null) return obtido === null || obtido === undefined || obtido === "";
  if (obtido === null || obtido === undefined) return false;
  return normalizar(esperado) === normalizar(obtido);
}

function itensOk(
  esperados: Caso["esperado"]["itens"],
  obtidos: Pedido["itens"] | undefined,
): boolean {
  if (!esperados) return true;
  if (!obtidos || obtidos.length !== esperados.length) return false;
  const restantes = obtidos.map((i) => ({
    nome: normalizar(i.nome),
    quantidade: i.quantidade,
    observacao: i.observacao,
  }));
  const porDetalhe = [...esperados].sort((a, b) => {
    const detalhes = (item: ItemEsperado) =>
      Number(item.observacao !== undefined) + Number(item.quantidade !== undefined);
    return detalhes(b) - detalhes(a);
  });
  for (const esperado of porDetalhe) {
    const alvo = normalizar(esperado.nome);
    const indice = restantes.findIndex(
      (o) =>
        o.nome === alvo &&
        (esperado.quantidade === undefined || o.quantidade === esperado.quantidade) &&
        (esperado.observacao === undefined || iguais(esperado.observacao, o.observacao)),
    );
    if (indice === -1) return false;
    restantes.splice(indice, 1);
  }
  return true;
}

export interface Comparacao {
  campo: string;
  ok: boolean;
}

export function compararCaso(
  esperado: Caso["esperado"],
  obtido: Pedido | null,
): Comparacao[] {
  const resultado: Comparacao[] = [];

  for (const campo of ["cliente", "telefone", "observacoes"] as const) {
    if (campo in esperado) {
      resultado.push({ campo, ok: iguais(esperado[campo] ?? null, obtido?.[campo]) });
    }
  }

  if (esperado.endereco) {
    for (const sub of CAMPOS_ENDERECO) {
      if (sub in esperado.endereco) {
        resultado.push({
          campo: `endereco.${sub}`,
          ok: iguais(esperado.endereco[sub] ?? null, obtido?.endereco?.[sub]),
        });
      }
    }
  }

  if ("formaPagamento" in esperado) {
    resultado.push({
      campo: "formaPagamento",
      ok: esperado.formaPagamento === obtido?.formaPagamento,
    });
  }

  if ("troco" in esperado) {
    resultado.push({ campo: "troco", ok: esperado.troco === obtido?.troco });
  }

  if ("itens" in esperado) {
    resultado.push({ campo: "itens", ok: itensOk(esperado.itens, obtido?.itens) });
  }

  return resultado;
}

export interface ResultadoCaso {
  id: string;
  erro?: string;
  comparacoes: Comparacao[];
  divergenciaItens?: { esperados: ItemEsperado[]; obtidos: Pedido["itens"] };
}

export interface Relatorio {
  metadados: {
    provedor: string;
    modeloConfigurado: string;
    promptSha256: string;
    versaoComparador: number;
    casosSha256: string;
  };
  totalCasos: number;
  casosComparados: number;
  falhasExtracao: number;
  casosCompletos: number;
  totalComparacoes: number;
  totalAcertos: number;
  acertoGeral: number | null;
  porCampo: { campo: string; acertos: number; total: number; taxa: number }[];
  casos: ResultadoCaso[];
  texto: string;
}

export async function rodarEvals({ intervaloMs = 0, idCaso }: { intervaloMs?: number; idCaso?: string } = {}): Promise<Relatorio> {
  const casos = idCaso ? CASOS.filter(({ id }) => id === idCaso) : CASOS;
  if (casos.length === 0) throw new Error(`Nenhum caso de avaliação encontrado para '${idCaso}'.`);

  const provedor = getProvedor();
  const metadados = {
    provedor: provedor.nome,
    modeloConfigurado: provedor.modelo,
    promptSha256: sha256(SYSTEM_PROMPT),
    versaoComparador: VERSAO_COMPARADOR,
    casosSha256: sha256(JSON.stringify(casos)),
  };
  const resultados: ResultadoCaso[] = [];

  for (const [indice, caso] of casos.entries()) {
    if (indice > 0 && intervaloMs > 0) await aguardar(intervaloMs);
    let pedido: Pedido;
    try {
      const { pedido: extraido } = await extrairPedido(caso.entrada);
      pedido = extraido;
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      resultados.push({ id: caso.id, erro, comparacoes: [] });
      continue;
    }
    const comparacoes = compararCaso(caso.esperado, pedido);
    const itensEsperados = caso.esperado.itens;
    const divergiuEmItens = comparacoes.some(({ campo, ok }) => campo === "itens" && !ok);
    resultados.push({
      id: caso.id,
      comparacoes,
      ...(itensEsperados && divergiuEmItens ? {
        divergenciaItens: { esperados: itensEsperados, obtidos: pedido.itens },
      } : {}),
    });
  }

  const acumulado = new Map<string, { acertos: number; total: number }>();
  const comparados = resultados.filter(({ comparacoes }) => comparacoes.length > 0);
  const comErro = resultados.filter(({ erro }) => erro !== undefined);
  let totalComparacoes = 0;
  let totalAcertos = 0;
  let casosCompletos = 0;

  for (const r of comparados) {
    if (r.comparacoes.every((c) => c.ok)) casosCompletos++;
    for (const c of r.comparacoes) {
      const atual = acumulado.get(c.campo) ?? { acertos: 0, total: 0 };
      atual.total++;
      if (c.ok) atual.acertos++;
      acumulado.set(c.campo, atual);
      totalComparacoes++;
      if (c.ok) totalAcertos++;
    }
  }

  const porCampo = [...acumulado.entries()]
    .map(([campo, v]) => ({ campo, ...v, taxa: v.acertos / v.total }))
    .sort((a, b) => a.campo.localeCompare(b.campo));

  const acertoGeral = totalComparacoes === 0 ? null : totalAcertos / totalComparacoes;

  const linhas: string[] = [];
  linhas.push("");
  linhas.push("Avaliação do extrator de pedidos");
  linhas.push("=".repeat(40));
  linhas.push(`Provedor: ${metadados.provedor}`);
  linhas.push(`Modelo configurado: ${metadados.modeloConfigurado}`);
  linhas.push(`Prompt (SHA-256): ${metadados.promptSha256}`);
  linhas.push(`Versão do comparador: ${metadados.versaoComparador}`);
  linhas.push(`Casos (SHA-256): ${metadados.casosSha256}`);
  linhas.push("");
  linhas.push(`Casos: ${casos.length}`);
  linhas.push(`Casos comparados: ${comparados.length}/${casos.length}`);
  linhas.push(`Falhas de extração: ${comErro.length}/${casos.length}`);
  if (acertoGeral === null) {
    linhas.push("Sem extrações para comparar.");
  } else {
    linhas.push(`Acerto geral (campo a campo): ${(acertoGeral * 100).toFixed(1)}%`);
    linhas.push(
      `Casos 100% corretos entre comparados: ${casosCompletos}/${comparados.length} (${(
        (casosCompletos / comparados.length) * 100
      ).toFixed(1)}%)`,
    );
    linhas.push("", "Acerto por campo:");
    for (const c of porCampo) {
      linhas.push(
        `  ${c.campo.padEnd(20)} ${(c.taxa * 100).toFixed(1).padStart(5)}%  (${c.acertos}/${c.total})`,
      );
    }
  }

  if (comErro.length > 0) {
    linhas.push("");
    linhas.push("Casos com erro de extração:");
    for (const r of comErro) linhas.push(`  - ${r.id}: ${r.erro}`);
  }

  const comDivergencia = comparados.filter((r) => r.comparacoes.some((c) => !c.ok));
  if (comDivergencia.length > 0) {
    linhas.push("");
    linhas.push("Casos com divergência:");
    for (const r of comDivergencia) {
      const campos = r.comparacoes
        .filter((c) => !c.ok)
        .map((c) => c.campo)
        .join(", ");
      linhas.push(`  - ${r.id}: ${campos}`);
      if (r.divergenciaItens) {
        linhas.push(`    Itens esperados: ${JSON.stringify(r.divergenciaItens.esperados)}`);
        linhas.push(`    Itens extraídos: ${JSON.stringify(r.divergenciaItens.obtidos)}`);
      }
    }
  }
  linhas.push("");

  return {
    metadados,
    totalCasos: casos.length,
    casosComparados: comparados.length,
    falhasExtracao: comErro.length,
    casosCompletos,
    totalComparacoes,
    totalAcertos,
    acertoGeral,
    porCampo,
    casos: resultados,
    texto: linhas.join("\n"),
  };
}
