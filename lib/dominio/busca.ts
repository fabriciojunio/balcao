// Ordena o estoque pelo que o cliente pediu. "iPhone 15" tem que trazer o 15
// na frente do 13, mesmo que o 13 seja mais barato.

import { semAcento } from "../texto.js";

const palavras = (texto: string): string[] =>
  semAcento(texto)
    .toLowerCase()
    // "128gb" e "iphone15" são escritos de todo jeito. "s23" fica inteiro.
    .replace(/(\d)\s*gb\b/g, "$1")
    .replace(/([a-z]{3,})(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 3 || /\d/.test(p));

/** Termos do modelo, como "15" e "s23". São eles que separam um aparelho do outro. */
const ehModelo = (palavra: string): boolean => /\d/.test(palavra);

/**
 * Devolve só o modelo pedido quando ele existe. Quando não existe, devolve
 * os parecidos, para a loja oferecer uma alternativa.
 */
export function ordenarPorPedido<T extends { descricao: string; precoTabela: number }>(
  produtos: readonly T[],
  termo: string,
): T[] {
  const pedidas = palavras(termo);
  const modelo = pedidas.filter(ehModelo);

  const avaliados = produtos
    .map((produto) => {
      const descricao = new Set(palavras(produto.descricao));
      return {
        produto,
        pontos: pedidas.filter((p) => descricao.has(p)).length,
        exato: modelo.length > 0 && modelo.every((p) => descricao.has(p)),
      };
    })
    .sort((a, b) => b.pontos - a.pontos || a.produto.precoTabela - b.produto.precoTabela);

  const exatos = avaliados.filter((a) => a.exato);
  return (exatos.length > 0 ? exatos : avaliados).map((a) => a.produto);
}
