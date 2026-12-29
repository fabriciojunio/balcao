// Quando a loja pode voltar a falar com quem parou de responder. Sem
// consentimento registrado, nunca: iniciar conversa não é responder.

import type { EstadoConversa } from "./conversa.js";

export interface RegraRetomada {
  readonly ativa: boolean;
  readonly aposHoras: number;
  readonly intervaloHoras: number;
  readonly maximo: number;
}

export interface SituacaoRetomada {
  readonly estado: EstadoConversa;
  readonly aceitaContato: boolean;
  readonly retomadas: number;
  readonly retomadaEm: Date | null;
  readonly ultimaMensagemEm: Date;
}

const UMA_HORA_MS = 3_600_000;

export const ESTADOS_RETOMAVEIS: readonly EstadoConversa[] = [
  "descoberta",
  "apresentacao",
  "avaliacao_usado",
  "negociacao",
  "fechamento",
  "retomada",
];

export function podeRetomar(s: SituacaoRetomada, regra: RegraRetomada, agora: Date): boolean {
  if (!regra.ativa || !s.aceitaContato) return false;
  if (!ESTADOS_RETOMAVEIS.includes(s.estado) || s.retomadas >= regra.maximo) return false;

  const horasDesde = (data: Date): number => (agora.getTime() - data.getTime()) / UMA_HORA_MS;
  if (horasDesde(s.ultimaMensagemEm) < regra.aposHoras) return false;
  return s.retomadaEm === null || horasDesde(s.retomadaEm) >= regra.intervaloHoras;
}
