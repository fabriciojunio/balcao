// Política de preço em vigor. Começa na configuração da loja e passa a valer
// a última versão publicada no painel. Versão publicada nunca é editada.

import type { PoliticaPreco, TabelaParcelamento } from "./dominio/preco.js";
import type { RepositorioPoliticas } from "./portas.js";
import { ok, type Result } from "./result.js";
import { paraPoliticaPreco, paraTabelaParcelamento, validarConfig } from "./tenant/carregar.js";
import type { ConfigTenant } from "./tenant/schema.js";

export type ConteudoPolitica = ConfigTenant["politica_preco"];

export interface PoliticaEmVigor {
  /** Zero é a política do arquivo da loja, antes da primeira publicação. */
  readonly versao: number;
  readonly id?: string;
  readonly conteudo: ConteudoPolitica;
}

export interface GestaoPrecos {
  atual(): PoliticaEmVigor;
  politica(): PoliticaPreco;
  parcelamento(): TabelaParcelamento;
  publicar(conteudo: unknown, usuarioId: string): Promise<Result<PoliticaEmVigor>>;
}

export async function criarGestaoPrecos(
  config: ConfigTenant,
  repositorio: RepositorioPoliticas,
): Promise<GestaoPrecos> {
  const validar = (conteudo: unknown): Result<ConfigTenant> => validarConfig({ ...config, politica_preco: conteudo });

  let vigente: PoliticaEmVigor = { versao: 0, conteudo: config.politica_preco };
  let configVigente = config;

  const gravada = await repositorio.vigente();
  if (gravada !== null) {
    const valida = validar(gravada.conteudo);
    // Vender com política ilegível é pior do que não subir.
    if (!valida.ok) throw new Error(`Política de preço versão ${gravada.versao} inválida no banco.`);
    configVigente = valida.value;
    vigente = { ...gravada, conteudo: valida.value.politica_preco };
  }

  return {
    atual: () => vigente,
    politica: () => paraPoliticaPreco(configVigente),
    parcelamento: () => paraTabelaParcelamento(configVigente),
    async publicar(conteudo, usuarioId) {
      const valida = validar(conteudo);
      if (!valida.ok) return valida;
      const publicada = await repositorio.publicar(valida.value.politica_preco, usuarioId);
      configVigente = valida.value;
      vigente = { ...publicada, conteudo: valida.value.politica_preco };
      return ok(vigente);
    },
  };
}
