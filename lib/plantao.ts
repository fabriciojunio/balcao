// Aviso no celular de quem está de plantão quando uma conversa fica
// esperando um vendedor. O aviso leva só o motivo: nada do cliente.

import type { Logger } from "./log.js";
import type { Canal, Relogio, RepositorioEscalonamentos } from "./portas.js";
import type { ConfigTenant } from "./tenant/schema.js";

export interface OpcoesPlantao {
  readonly config: ConfigTenant;
  readonly canal: Canal;
  readonly relogio: Relogio;
  readonly log: Logger;
}

export function escalonamentosComAviso(
  repositorio: RepositorioEscalonamentos,
  opcoes: OpcoesPlantao,
): RepositorioEscalonamentos {
  const { canal, relogio, log } = opcoes;
  const { telefone, intervalo_minutos, modelo_aviso, idioma } = opcoes.config.plantao;
  if (telefone === "") return repositorio;

  let ultimoAviso = Number.NEGATIVE_INFINITY;

  const avisar = async (motivo: string): Promise<void> => {
    const agora = relogio.agora().getTime();
    if (agora - ultimoAviso < intervalo_minutos * 60_000) return;
    ultimoAviso = agora;

    const legivel = motivo.replaceAll("_", " ");
    const envio =
      modelo_aviso !== "" && canal.enviarModelo !== undefined
        ? await canal.enviarModelo(telefone, { nome: modelo_aviso, idioma, parametros: [legivel] })
        : await canal.enviar(telefone, `Tem cliente esperando um vendedor (${legivel}). Abra o painel para assumir.`);
    if (!envio.ok) log.error("plantao.aviso_falhou", { motivo: envio.error.message });
  };

  return {
    assumir: (id, usuarioId) => repositorio.assumir(id, usuarioId),
    listarAbertos: (limite) => repositorio.listarAbertos(limite),
    async criar(conversaId, motivo, resumo) {
      const criado = await repositorio.criar(conversaId, motivo, resumo);
      // Falha no aviso não pode derrubar o atendimento.
      await avisar(motivo).catch((e: unknown) => log.error("plantao.aviso_falhou", { motivo: String(e) }));
      return criado;
    },
  };
}
