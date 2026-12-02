"use client";

import { useState } from "react";
import { CARDAPIO, calcularValoresPedido, formatarCentavos } from "@/lib/cardapio";
import type { itensForaDoCardapio } from "@/lib/cardapio";
import {
  FORMAS_PAGAMENTO,
  type Endereco,
  type Item,
  type Pedido,
} from "@/schemas/pedido";

const EXEMPLO =
  "Boa noite! Queria 2 x-burger e 1 coca lata. Entrega na rua das Flores 123, apto 4, centro. Pago no pix. Obs: um dos burgers sem cebola. Meu nome é Ana, tel 11 90000-0000";

type RevisaoPedido = Readonly<{
  pedido: Pedido;
  pendencias: ReturnType<typeof itensForaDoCardapio>;
}>;

const ROTULO_PAGAMENTO: Record<string, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  outro: "Outro",
  nao_informado: "Não informado",
};

const ROTULO_ENDERECO: Record<keyof Endereco, string> = {
  rua: "Rua",
  numero: "Número",
  complemento: "Complemento",
  bairro: "Bairro",
  cidade: "Cidade",
  referencia: "Referência",
};

function normalizarCampoOpcional(valor: string | null): string | null {
  const texto = valor?.trim();
  return !texto || texto.toLowerCase() === "null" ? null : valor;
}

function Campo({
  rotulo,
  valor,
  onChange,
  placeholder,
  lista,
}: {
  rotulo: string;
  valor: string | null;
  onChange: (v: string | null) => void;
  placeholder?: string;
  lista?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-zinc-600 dark:text-zinc-400">{rotulo}</span>
      <input
        value={valor ?? ""}
        placeholder={placeholder}
        list={lista}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
        className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-300"
      />
    </label>
  );
}

export default function Extrator() {
  const [texto, setTexto] = useState("");
  const [processando, setProcessando] = useState<"POST" | "PATCH" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [revisao, setRevisao] = useState<RevisaoPedido | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [copiado, setCopiado] = useState(false);
  const valores = pedido ? calcularValoresPedido(pedido) : null;
  const temItemForaDoCardapio = valores?.valoresItens.some(({ unitarioCentavos }) => unitarioCentavos === null);

  function alterarTexto(novoTexto: string) {
    setTexto(novoTexto);
    setErro(null);
    setRevisao(null);
  }

  async function solicitarPedido(metodo: "POST" | "PATCH", corpo: { texto: string } | { pedido: Pedido }) {
    setProcessando(metodo);
    setErro(null);
    setCopiado(false);
    if (metodo === "POST") setRevisao(null);
    try {
      const resposta = await fetch("/api/extract", {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const dados = await resposta.json();
      if (!resposta.ok) {
        setErro(dados?.erro ?? `Falha ao processar o pedido (HTTP ${resposta.status}).`);
        setRevisao(dados?.detalhes?.revisao ?? null);
        setPedido(null);
        return;
      }
      setRevisao(null);
      const recebido = dados.pedido as Pedido;
      const endereco = { ...recebido.endereco };
      for (const campo of Object.keys(ROTULO_ENDERECO) as (keyof Endereco)[]) {
        endereco[campo] = normalizarCampoOpcional(endereco[campo]);
      }
      setPedido({
        ...recebido,
        cliente: normalizarCampoOpcional(recebido.cliente),
        telefone: normalizarCampoOpcional(recebido.telefone),
        endereco,
        itens: recebido.itens.map((item) => ({
          ...item,
          observacao: normalizarCampoOpcional(item.observacao),
        })),
        observacoes: normalizarCampoOpcional(recebido.observacoes),
      });
    } catch (e) {
      setErro(
        e instanceof Error ? `Erro de rede: ${e.message}` : "Erro inesperado.",
      );
      setPedido(null);
    } finally {
      setProcessando(null);
    }
  }

  function atualizarEndereco(campo: keyof Endereco, valor: string | null) {
    setPedido((p) => (p ? { ...p, endereco: { ...p.endereco, [campo]: valor } } : p));
  }

  function atualizarItem(indice: number, patch: Partial<Item>) {
    setPedido((p) => {
      if (!p) return p;
      const itens = p.itens.map((it, i) => (i === indice ? { ...it, ...patch } : it));
      return { ...p, itens };
    });
  }

  function adicionarItem() {
    setPedido((p) =>
      p
        ? {
            ...p,
            itens: [...p.itens, { nome: "", quantidade: 1, observacao: null }],
          }
        : p,
    );
  }

  function removerItem(indice: number) {
    setPedido((p) =>
      p ? { ...p, itens: p.itens.filter((_, i) => i !== indice) } : p,
    );
  }

  async function copiarJson() {
    if (!pedido || temItemForaDoCardapio) return;
    await navigator.clipboard.writeText(JSON.stringify(pedido, null, 2));
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1500);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Extrator de pedidos</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Cole a mensagem do cliente em texto livre e receba o pedido estruturado,
          editável.
        </p>
      </header>

      <details open className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <summary className="cursor-pointer font-semibold">Cardápio de exemplo</summary>
        <ul className="mt-3 grid gap-x-6 sm:grid-cols-2">
          {CARDAPIO.map(({ nome, precoCentavos }) => (
            <li key={nome} className="flex justify-between gap-3 border-b border-zinc-100 py-2 text-sm dark:border-zinc-800">
              <span>{nome}</span>
              <span className="font-medium tabular-nums">{formatarCentavos(precoCentavos)}</span>
            </li>
          ))}
        </ul>
      </details>
      <datalist id="produtos-cardapio">
        {CARDAPIO.map(({ nome }) => <option key={nome} value={nome} />)}
      </datalist>

      <section className="flex flex-col gap-3">
        <textarea
          value={texto}
          onChange={(e) => alterarTexto(e.target.value)}
          disabled={processando !== null}
          rows={5}
          placeholder={EXEMPLO}
          className="w-full resize-y rounded-lg border border-zinc-300 bg-white p-3 text-sm text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-300"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={() => solicitarPedido("POST", { texto })}
            disabled={processando !== null || texto.trim() === ""}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {processando === "POST" ? "Extraindo…" : "Extrair"}
          </button>
          <button
            onClick={() => alterarTexto(EXEMPLO)}
            disabled={processando !== null}
            className="text-sm text-zinc-500 underline-offset-4 hover:underline"
          >
            usar exemplo
          </button>
        </div>
      </section>

      {erro && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {erro}
        </div>
      )}

      {revisao && (
        <section aria-labelledby="sugestoes-pedido" className="rounded-xl border border-zinc-200 p-4 text-sm dark:border-zinc-800">
          <h2 id="sugestoes-pedido" className="font-semibold">Sugestões do cardápio</h2>
          <ul className="my-3 grid gap-2">
            {revisao.pendencias.map(({ indice, nome, sugestao }) => (
              <li key={indice}>
                {sugestao ? (
                  <>Para “{nome}”, você quis dizer <strong>{sugestao.nome}</strong>? {formatarCentavos(sugestao.precoCentavos)} por unidade.</>
                ) : (
                  <>Revise “{nome}” na mensagem antes de confirmar o pedido.</>
                )}
              </li>
            ))}
          </ul>
          <button
            onClick={() => solicitarPedido("PATCH", { pedido: revisao.pedido })}
            disabled={processando !== null || revisao.pendencias.some(({ sugestao }) => sugestao === null)}
            className="rounded-lg bg-zinc-900 px-4 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {processando === "PATCH" ? "Confirmando…" : "Confirmar e gerar pedido"}
          </button>
        </section>
      )}

      {pedido && valores && (
        <section className="flex flex-col gap-6 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium">Pedido extraído</h2>
            <button
              onClick={copiarJson}
              disabled={temItemForaDoCardapio}
              className="text-sm text-zinc-500 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
            >
              {copiado ? "copiado!" : "copiar JSON"}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo
              rotulo="Cliente"
              valor={pedido.cliente}
              onChange={(v) => setPedido({ ...pedido, cliente: v })}
            />
            <Campo
              rotulo="Telefone"
              valor={pedido.telefone}
              onChange={(v) => setPedido({ ...pedido, telefone: v })}
            />
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
              Endereço
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(Object.keys(ROTULO_ENDERECO) as (keyof Endereco)[]).map((campo) => (
                <Campo
                  key={campo}
                  rotulo={ROTULO_ENDERECO[campo]}
                  valor={pedido.endereco[campo]}
                  onChange={(v) => atualizarEndereco(campo, v)}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
                Itens solicitados
              </h3>
              <button
                onClick={adicionarItem}
                className="text-sm text-zinc-500 underline-offset-4 hover:underline"
              >
                + item
              </button>
            </div>
            {pedido.itens.length === 0 && (
              <p className="text-sm text-zinc-500">Nenhum item identificado.</p>
            )}
            {temItemForaDoCardapio && (
              <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                Remova ou corrija os itens fora do cardápio para calcular o total e copiar o pedido.
              </p>
            )}
            {pedido.itens.map((item, i) => (
              <div
                key={i}
                className="grid grid-cols-12 items-end gap-2 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900"
              >
                <div className="col-span-12 sm:col-span-6">
                  <Campo
                    rotulo="Item"
                    valor={item.nome}
                    lista="produtos-cardapio"
                    onChange={(v) => atualizarItem(i, { nome: v ?? "" })}
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="font-medium text-zinc-600 dark:text-zinc-400">
                      Qtd.
                    </span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={item.quantidade}
                      onChange={(e) =>
                        atualizarItem(i, {
                          quantidade: Math.max(1, Math.trunc(e.target.valueAsNumber) || 1),
                        })
                      }
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                </div>
                <div className="col-span-8 sm:col-span-3">
                  <Campo
                    rotulo="Obs."
                    valor={item.observacao}
                    onChange={(v) => atualizarItem(i, { observacao: v })}
                  />
                </div>
                <div className="col-span-12 sm:col-span-1">
                  <button
                    onClick={() => removerItem(i)}
                    aria-label={`Remover ${item.nome || "item"}`}
                    className="w-full rounded-lg border border-zinc-300 py-2 text-sm text-zinc-500 hover:border-red-400 hover:text-red-600 dark:border-zinc-700"
                  >
                    ×
                  </button>
                </div>
                {valores.valoresItens[i].subtotalCentavos === null && (
                  <p className="col-span-12 text-sm font-medium text-amber-800 dark:text-amber-300">
                    {valores.valoresItens[i].unitarioCentavos === null
                      ? "Fora do cardápio"
                      : "Revise a quantidade"}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span id="forma-pagamento" className="font-medium text-zinc-600 dark:text-zinc-400">
                Forma de pagamento
              </span>
              <select
                aria-labelledby="forma-pagamento"
                value={pedido.formaPagamento}
                onChange={(e) =>
                  setPedido({
                    ...pedido,
                    formaPagamento: e.target.value as Pedido["formaPagamento"],
                  })
                }
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {FORMAS_PAGAMENTO.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_PAGAMENTO[f]}
                  </option>
                ))}
              </select>
            </label>
            {pedido.formaPagamento === "dinheiro" && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-zinc-600 dark:text-zinc-400">
                  Valor entregue pelo cliente (R$)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pedido.troco ?? ""}
                  onChange={(e) =>
                    setPedido({
                      ...pedido,
                      troco: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
            )}
          </div>

          <section aria-labelledby="resumo-pedido" className="grid gap-3 rounded-lg bg-zinc-100 p-4 text-sm dark:bg-zinc-900">
            <h3 id="resumo-pedido" className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Resumo</h3>
            {valores.valoresItens.some(({ unitarioCentavos }) => unitarioCentavos !== null) && (
              <table className="w-full table-fixed">
                <thead>
                  <tr className="border-b border-zinc-300 text-left text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
                    <th scope="col" className="w-[36%] pb-2 pr-2 font-medium">Item</th>
                    <th scope="col" className="w-[14%] pb-2 text-right font-medium">Qtd.</th>
                    <th scope="col" className="w-[25%] pb-2 text-right font-medium">Unitário</th>
                    <th scope="col" className="w-[25%] pb-2 text-right font-medium">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {pedido.itens.map(({ nome, quantidade }, i) => {
                    const { unitarioCentavos, subtotalCentavos } = valores.valoresItens[i];
                    if (unitarioCentavos === null) return null;

                    return (
                      <tr key={i} className="border-b border-zinc-200 align-top dark:border-zinc-800">
                        <th scope="row" className="break-words py-2 pr-2 text-left font-medium">{nome.trim() || "Item sem nome"}</th>
                        <td className="break-words py-2 text-right tabular-nums">{quantidade}</td>
                        <td className="break-words py-2 pl-1 text-right tabular-nums">{formatarCentavos(unitarioCentavos)}</td>
                        <td className="break-words py-2 pl-1 text-right tabular-nums">{subtotalCentavos === null ? "—" : formatarCentavos(subtotalCentavos)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div aria-live="polite" className="grid gap-1">
              <div className="flex items-baseline justify-between gap-3 font-semibold">
                <span>Total dos itens</span>
                <span className="tabular-nums">
                  {valores.totalCentavos === null ? "—" : formatarCentavos(valores.totalCentavos)}
                </span>
              </div>
              {valores.totalCentavos === null && pedido.itens.length > 0 && !temItemForaDoCardapio && (
                <p>Revise os itens sinalizados para calcular o total.</p>
              )}
              {pedido.formaPagamento === "dinheiro" && valores.totalCentavos !== null && (
                <p>
                  {valores.saldoCentavos === null
                    ? "Informe o valor entregue para calcular o troco."
                    : valores.saldoCentavos < 0
                      ? `Valor insuficiente. Faltam ${formatarCentavos(-valores.saldoCentavos)}.`
                      : `Troco a devolver: ${formatarCentavos(valores.saldoCentavos)}`}
                </p>
              )}
            </div>
          </section>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-600 dark:text-zinc-400">
              Observações
            </span>
            <textarea
              value={pedido.observacoes ?? ""}
              onChange={(e) =>
                setPedido({
                  ...pedido,
                  observacoes: e.target.value === "" ? null : e.target.value,
                })
              }
              rows={2}
              className="w-full resize-y rounded-lg border border-zinc-300 bg-white p-3 text-zinc-900 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
        </section>
      )}
    </div>
  );
}
