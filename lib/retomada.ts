// Envia a retomada a quem consentiu e parou de responder. Fora da janela de
// 24 horas a Meta só aceita modelo aprovado, então texto livre não entra aqui.

import { lojaAberta } from "./dominio/horario.js";
import { podeRetomar } from "./dominio/retomada.js";
import type { Logger } from "./log.js";
import type { Canal, Relogio, RepositorioAuditoria, RepositorioRetomadas } from "./portas.js";
import type { ConfigTenant } from "./tenant/schema.js";

export interface DependenciasRetomada {
  readonly config: ConfigTenant;
  readonly retomadas: RepositorioRetomadas;
  readonly auditoria: RepositorioAuditoria;
  readonly canal: Canal;
  readonly relogio: Relogio;
  readonly log: Logger;
}

export interface ResultadoRetomada {
  readonly candidatas: number;
  readonly enviadas: number;
  readonly falhas: number;
}

const LOTE = 50;

export async function retomarConversas(
  deps: DependenciasRetomada,
  opcoes: { readonly simular?: boolean } = {},
): Promise<ResultadoRetomada> {
  const { retomada, tenant } = deps.config;
  const agora = deps.relogio.agora();
  const nada = { candidatas: 0, enviadas: 0, falhas: 0 };

  if (!retomada.ativa || !lojaAberta(tenant.horario, tenant.fuso, agora)) return nada;
  const { enviarModelo } = deps.canal;
  if (enviarModelo === undefined) return nada;

  const regra = {
    ativa: retomada.ativa,
    aposHoras: retomada.apos_horas,
    intervaloHoras: retomada.intervalo_horas,
    maximo: retomada.maximo,
  };
  const paradasAntesDe = new Date(agora.getTime() - regra.aposHoras * 3_600_000);
  const candidatas = (await deps.retomadas.paradas(paradasAntesDe, regra.maximo, LOTE)).filter((c) =>
    podeRetomar(c, regra, agora),
  );
  if (opcoes.simular === true) return { ...nada, candidatas: candidatas.length };

  let enviadas = 0;
  for (const candidata of candidatas) {
    // Conta antes de enviar: se o processo cair no meio, o pior caso é uma
    // retomada a menos, nunca uma a mais.
    await deps.retomadas.registrar(candidata.conversaId, `(retomada enviada: ${retomada.modelo})`);
    const envio = await enviarModelo(candidata.telefone, {
      nome: retomada.modelo,
      idioma: retomada.idioma,
      parametros: [candidata.nome ?? "cliente"],
    });
    await deps.auditoria.registrar("retomada", { modelo: retomada.modelo, entregue: envio.ok }, candidata.conversaId);
    if (envio.ok) enviadas += 1;
    else deps.log.error("retomada.falha_no_envio", { motivo: envio.error.message });
  }

  return { candidatas: candidatas.length, enviadas, falhas: candidatas.length - enviadas };
}
