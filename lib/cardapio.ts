import type { Pedido } from "@/schemas/pedido";

export const CARDAPIO = [
  { nome: "X-burger", precoCentavos: 1890, aliases: ["x-burguer", "x burger", "x burguer", "xburguer", "xburger"] },
  { nome: "X-salada", precoCentavos: 2190, aliases: ["x salada", "xsalada"] },
  { nome: "X-bacon", precoCentavos: 2490, aliases: ["x bacon", "xbacon"] },
  { nome: "Batata frita", precoCentavos: 1490, aliases: ["fritas", "porção de fritas", "batata fritas"] },
  { nome: "Coca lata", precoCentavos: 650, aliases: ["coca-cola lata", "coca-cola em lata", "coca em lata"] },
  { nome: "Água sem gás", precoCentavos: 400, aliases: [] },
] as const;

function normalizarNome(nome: string) {
  return nome.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

const precos = new Map<string, number>(CARDAPIO.flatMap(({ nome, aliases, precoCentavos }) =>
  [nome, ...aliases].map((rotulo) => [normalizarNome(rotulo), precoCentavos] as const),
));

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatarCentavos(valor: number) {
  return moeda.format(valor / 100);
}

export function buscarPrecoCentavos(nome: string) {
  return precos.get(normalizarNome(nome)) ?? null;
}

function nomeParaSugestao(nome: string) {
  return normalizarNome(nome).replace(/^xis[\s-]+/, "x ").replace(/[\s-]/g, "");
}

function distanciaAteUmaEdicao(a: string, b: string): 0 | 1 | null {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return null;

  const [curto, longo] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < curto.length && curto[i] === longo[i]) i++;

  if (curto.length !== longo.length) {
    return curto.slice(i) === longo.slice(i + 1) ? 1 : null;
  }
  if (curto.slice(i + 1) === longo.slice(i + 1)) return 1;
  return curto[i] === longo[i + 1] && curto[i + 1] === longo[i] &&
    curto.slice(i + 2) === longo.slice(i + 2) ? 1 : null;
}

export function sugerirProduto(nome: string) {
  const busca = nomeParaSugestao(nome);
  if (busca.length < 4 || buscarPrecoCentavos(nome) !== null) return null;

  const candidatos = CARDAPIO.map((produto) => {
    const distancias = [produto.nome, ...produto.aliases].map((rotulo) =>
      distanciaAteUmaEdicao(busca, nomeParaSugestao(rotulo)),
    );
    const distancia = distancias.includes(0) ? 0 : distancias.includes(1) ? 1 : null;
    return { produto, distancia };
  });
  const exatos = candidatos.filter(({ distancia }) => distancia === 0);
  const melhores = exatos.length > 0 ? exatos : candidatos.filter(({ distancia }) => distancia === 1);
  if (melhores.length !== 1) return null;

  const { nome: nomeSugerido, precoCentavos } = melhores[0].produto;
  return { nome: nomeSugerido, precoCentavos };
}

export function itensForaDoCardapio(itens: Pedido["itens"]) {
  return itens.flatMap(({ nome }, indice) => buscarPrecoCentavos(nome) === null
    ? [{ indice, nome, sugestao: sugerirProduto(nome) }]
    : [],
  );
}

export function calcularValoresPedido({ itens, formaPagamento, troco }: Pedido) {
  const valoresItens = itens.map(({ nome, quantidade }) => {
    const unitarioCentavos = buscarPrecoCentavos(nome);
    const subtotal = unitarioCentavos === null ? null : unitarioCentavos * quantidade;
    const subtotalCentavos = Number.isSafeInteger(quantidade) && quantidade > 0 && Number.isSafeInteger(subtotal)
      ? subtotal
      : null;
    return { unitarioCentavos, subtotalCentavos };
  });

  const soma = valoresItens.reduce<number | null>((total, { subtotalCentavos }) =>
    total === null || subtotalCentavos === null ? null : total + subtotalCentavos,
  0);
  const totalCentavos = itens.length > 0 && Number.isSafeInteger(soma) ? soma : null;
  const entregueCentavos = troco === null ? null : Math.round(troco * 100);
  const saldoCentavos = formaPagamento === "dinheiro" && totalCentavos !== null &&
    entregueCentavos !== null && Number.isSafeInteger(entregueCentavos) && entregueCentavos >= 0
    ? entregueCentavos - totalCentavos
    : null;

  return { valoresItens, totalCentavos, saldoCentavos };
}
