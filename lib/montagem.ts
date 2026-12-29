import type { AdaptadoresMemoria } from "./adaptadores/memoria.js";
import type { Logger } from "./log.js";
import type { DependenciasOrquestrador } from "./orquestrador.js";
import type { Canal, ClienteModelo, Relogio } from "./portas.js";
import type { GestaoPrecos } from "./precos.js";
import {
  paraContextoAuditoriaBase,
  paraPoliticaPreco,
  paraRegraTroca,
  paraTabelaParcelamento,
} from "./tenant/carregar.js";
import type { ConfigTenant } from "./tenant/schema.js";

/** O que é só do painel ou de rotina não entra no orquestrador. */
type Repositorios = Omit<
  AdaptadoresMemoria,
  "estado" | "canal" | "usuarios" | "metricas" | "politicas" | "retomadas" | "titular"
>;

export interface OpcoesMontagem {
  readonly config: ConfigTenant;
  readonly repositorios: Repositorios;
  readonly modelo: ClienteModelo;
  readonly canal: Canal;
  readonly relogio: Relogio;
  readonly log: Logger;
  readonly agenteAtivo: () => boolean;
  /** Sem ela, vale a política do arquivo da loja. */
  readonly precos?: GestaoPrecos;
}

/** Junta configuração, domínio e adaptadores num orquestrador pronto para uso. */
export function montarOrquestrador(opcoes: OpcoesMontagem): DependenciasOrquestrador {
  const { precos } = opcoes;
  const politica = paraPoliticaPreco(opcoes.config);
  const tabelaParcelamento = paraTabelaParcelamento(opcoes.config);

  return {
    config: opcoes.config,
    // Lidos a cada uso: preço publicado no painel vale na mensagem seguinte.
    get politica() {
      return precos?.politica() ?? politica;
    },
    get tabelaParcelamento() {
      return precos?.parcelamento() ?? tabelaParcelamento;
    },
    get politicaId() {
      return precos?.atual().id;
    },
    regraTroca: paraRegraTroca(opcoes.config),
    contextoBase: paraContextoAuditoriaBase(opcoes.config),
    ...opcoes.repositorios,
    modelo: opcoes.modelo,
    canal: opcoes.canal,
    relogio: opcoes.relogio,
    log: opcoes.log,
    agenteAtivo: opcoes.agenteAtivo,
  };
}
