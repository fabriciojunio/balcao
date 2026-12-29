// Leitura do estoque exportado pelo sistema da loja. Uma linha errada recusa
// o arquivo inteiro: estoque pela metade vende o que não existe.

import { analisarMoedaBR, type Centavos } from "./dinheiro.js";
import { CATEGORIAS, type CategoriaProduto } from "./dominio/preco.js";
import { erro, ok, type Result } from "./result.js";
import { normalizarChave } from "./texto.js";

export interface ProdutoImportado {
  readonly sku: string;
  readonly descricao: string;
  readonly categoria: CategoriaProduto;
  readonly precoTabela: Centavos;
  readonly custo: Centavos;
  readonly quantidade: number;
  readonly memoriaGb: number | null;
  readonly cor: string | null;
  readonly etiquetas: readonly string[];
}

const OBRIGATORIAS = ["sku", "descricao", "categoria", "preco", "custo", "quantidade"] as const;
const MAXIMO_DE_LINHAS = 20_000;

/** Separa um CSV respeitando aspas, inclusive com quebra de linha dentro. */
export function separarCsv(conteudo: string): string[][] {
  const texto = conteudo.replace(/^\uFEFF/, "");
  const cabecalho = texto.split(/\r?\n/, 1)[0] ?? "";
  const separador = cabecalho.includes(";") ? ";" : ",";

  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let entreAspas = false;

  const fecharLinha = (): void => {
    linha.push(campo.trim());
    if (linha.some((c) => c !== "")) linhas.push(linha);
    linha = [];
    campo = "";
  };

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (entreAspas) {
      if (c !== '"') campo += c;
      else if (texto[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else entreAspas = false;
    } else if (c === '"') entreAspas = true;
    else if (c === separador) {
      linha.push(campo.trim());
      campo = "";
    } else if (c === "\n") fecharLinha();
    else if (c !== "\r") campo += c;
  }
  fecharLinha();
  return linhas;
}

export function lerEstoqueCsv(conteudo: string): Result<ProdutoImportado[]> {
  const [cabecalho, ...linhas] = separarCsv(conteudo);
  if (cabecalho === undefined || linhas.length === 0) return erro("VALIDACAO", "Arquivo de estoque vazio.");
  if (linhas.length > MAXIMO_DE_LINHAS) {
    return erro("VALIDACAO", `Arquivo com mais de ${MAXIMO_DE_LINHAS} linhas.`);
  }

  const colunas = cabecalho.map(normalizarChave);
  const faltando = OBRIGATORIAS.filter((c) => !colunas.includes(c));
  if (faltando.length > 0) return erro("VALIDACAO", `Faltam colunas: ${faltando.join(", ")}.`);

  const problemas: string[] = [];
  const vistos = new Set<string>();
  const produtos: ProdutoImportado[] = [];

  linhas.forEach((linha, indice) => {
    const numero = indice + 2;
    const campo = (nome: string): string => linha[colunas.indexOf(nome)] ?? "";
    const problema = (texto: string): void => void problemas.push(`linha ${numero}: ${texto}`);

    const sku = campo("sku");
    const categoria = normalizarChave(campo("categoria")) as CategoriaProduto;
    const preco = analisarMoedaBR(campo("preco"));
    const custo = analisarMoedaBR(campo("custo"));
    const quantidade = Number(campo("quantidade"));
    const memoria = campo("memoria_gb");

    const antes = problemas.length;
    if (sku === "") problema("sku vazio");
    if (vistos.has(sku)) problema(`sku ${sku} repetido`);
    vistos.add(sku);
    if (campo("descricao") === "") problema("descrição vazia");
    if (!CATEGORIAS.includes(categoria)) problema(`categoria desconhecida: ${campo("categoria")}`);
    if (preco === null || preco <= 0) problema(`preço inválido: ${campo("preco")}`);
    if (custo === null || custo < 0) problema(`custo inválido: ${campo("custo")}`);
    if (campo("quantidade") === "" || !Number.isInteger(quantidade) || quantidade < 0) {
      problema(`quantidade inválida: ${campo("quantidade")}`);
    }
    if (memoria !== "" && !/^\d+$/.test(memoria)) problema(`memória inválida: ${memoria}`);
    if (problemas.length > antes) return;

    produtos.push({
      sku,
      descricao: campo("descricao"),
      categoria,
      precoTabela: preco!,
      custo: custo!,
      quantidade,
      memoriaGb: memoria === "" ? null : Number(memoria),
      cor: campo("cor") === "" ? null : campo("cor"),
      etiquetas: campo("etiquetas").split("|").map((e) => e.trim()).filter((e) => e !== ""),
    });
  });

  return problemas.length > 0
    ? erro("VALIDACAO", `${problemas.length} problema(s) no arquivo de estoque.`, { problemas })
    : ok(produtos);
}
