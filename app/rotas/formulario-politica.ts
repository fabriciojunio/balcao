// Converte o formulário de preços na política da loja. Campo ilegível vira
// NaN de propósito: quem recusa é o mesmo esquema que valida o arquivo.

import type { ConteudoPolitica } from "../../lib/precos.js";

type Corpo = Readonly<Record<string, string | undefined>>;

function numero(texto: string | undefined): number {
  const limpo = (texto ?? "").trim().replace("%", "").replace(",", ".");
  return limpo === "" ? Number.NaN : Number(limpo);
}

const lista = (texto: string | undefined): string[] =>
  (texto ?? "").split(/[;\n]/).map((t) => t.trim()).filter((t) => t !== "");

/** "1: 0; 2: 2,4" vira { "1": 0, "2": 2.4 }. */
function parcelas(texto: string | undefined): Record<string, number> {
  return Object.fromEntries(
    lista(texto).map((par) => {
      const [quantidade = "", taxa] = par.split(":");
      return [quantidade.trim(), numero(taxa)];
    }),
  );
}

export function politicaDoFormulario(corpo: Corpo, atual: ConteudoPolitica): unknown {
  return {
    ...atual,
    margem_minima_percentual: numero(corpo.margem),
    teto_desconto_percentual: {
      novo_lacrado: numero(corpo.teto_novo),
      seminovo: numero(corpo.teto_seminovo),
      acessorio: numero(corpo.teto_acessorio),
    },
    concessao_por_rodada: lista(corpo.concessao).map(numero),
    alcada_aprovacao_humana_reais: numero(corpo.alcada),
    taxas_parcelamento: parcelas(corpo.parcelas),
  };
}
