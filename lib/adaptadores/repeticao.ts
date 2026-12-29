// Repete o envio quando a falha é passageira. Estouro de tempo não entra: a
// Meta pode ter entregue, e repetir mandaria a mesma mensagem duas vezes.

import type { Logger } from "../log.js";
import type { Canal, EnvioCanal } from "../portas.js";
import type { Result } from "../result.js";

export interface OpcoesRepeticao {
  readonly tentativas?: number;
  readonly esperaInicialMs?: number;
  readonly esperar?: (ms: number) => Promise<void>;
  readonly log: Logger;
}

const dormir = (ms: number): Promise<void> => new Promise((pronto) => setTimeout(pronto, ms));

export function canalComRepeticao(canal: Canal, opcoes: OpcoesRepeticao): Canal {
  const tentativas = opcoes.tentativas ?? 3;
  const esperaInicial = opcoes.esperaInicialMs ?? 500;
  const esperar = opcoes.esperar ?? dormir;

  const repetir = async (enviar: () => Promise<Result<EnvioCanal>>): Promise<Result<EnvioCanal>> => {
    let resultado = await enviar();
    for (let feita = 1; feita < tentativas; feita++) {
      if (resultado.ok || resultado.error.detalhes?.transitoria !== true) return resultado;
      opcoes.log.warn("canal.nova_tentativa", { tentativa: feita + 1, motivo: resultado.error.message });
      await esperar(esperaInicial * 2 ** (feita - 1));
      resultado = await enviar();
    }
    return resultado;
  };

  const { enviarImagem, enviarModelo, baixarMidia } = canal;
  return {
    nome: canal.nome,
    enviar: (telefone, texto) => repetir(() => canal.enviar(telefone, texto)),
    ...(enviarImagem === undefined
      ? {}
      : { enviarImagem: (telefone, imagem, legenda) => repetir(() => enviarImagem(telefone, imagem, legenda)) }),
    ...(enviarModelo === undefined
      ? {}
      : { enviarModelo: (telefone, modelo) => repetir(() => enviarModelo(telefone, modelo)) }),
    ...(baixarMidia === undefined ? {} : { baixarMidia }),
  };
}
