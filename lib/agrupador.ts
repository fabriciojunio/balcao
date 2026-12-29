// Junta a mensagem que o cliente quebra em várias e atende cada telefone em
// fila: duas mensagens da mesma pessoa nunca são processadas ao mesmo tempo.

import type { Logger } from "./log.js";
import type { MensagemRecebida } from "./orquestrador.js";

/** Quem não para de digitar também é atendido: a espera tem limite. */
const MAXIMO_DE_JANELAS = 3;

export interface OpcoesAgrupador {
  readonly janelaMs: number;
  readonly atender: (mensagem: MensagemRecebida) => Promise<unknown>;
  readonly log: Logger;
}

export interface Agrupador {
  receber(mensagem: MensagemRecebida): void;
  /** Atende já o que está esperando a janela e aguarda terminar. */
  descarregar(): Promise<void>;
}

interface Espera {
  mensagens: MensagemRecebida[];
  alarme?: ReturnType<typeof setTimeout>;
  desde: number;
}

export function criarAgrupador(opcoes: OpcoesAgrupador): Agrupador {
  const esperando = new Map<string, Espera>();
  const filas = new Map<string, Promise<void>>();

  const enfileirar = (telefone: string, mensagens: readonly MensagemRecebida[]): void => {
    const anterior = filas.get(telefone) ?? Promise.resolve();
    const atual = anterior.then(async () => {
      for (const mensagem of juntar(mensagens)) {
        try {
          await opcoes.atender(mensagem);
        } catch (e) {
          opcoes.log.error("atendimento.excecao", { motivo: (e as Error).message });
        }
      }
    });
    filas.set(telefone, atual);
    void atual.then(() => {
      if (filas.get(telefone) === atual) filas.delete(telefone);
    });
  };

  const liberar = (telefone: string): void => {
    const espera = esperando.get(telefone);
    if (espera === undefined) return;
    clearTimeout(espera.alarme);
    esperando.delete(telefone);
    enfileirar(telefone, espera.mensagens);
  };

  return {
    receber(mensagem) {
      const { telefone, idExterno } = mensagem;
      if (opcoes.janelaMs === 0) return enfileirar(telefone, [mensagem]);

      const espera = esperando.get(telefone) ?? { mensagens: [], desde: Date.now() };
      if (idExterno !== undefined && espera.mensagens.some((m) => m.idExterno === idExterno)) return;

      espera.mensagens.push(mensagem);
      clearTimeout(espera.alarme);
      const limite = espera.desde + opcoes.janelaMs * MAXIMO_DE_JANELAS - Date.now();
      espera.alarme = setTimeout(() => liberar(telefone), Math.max(Math.min(opcoes.janelaMs, limite), 0));
      esperando.set(telefone, espera);
    },

    async descarregar() {
      for (const telefone of [...esperando.keys()]) liberar(telefone);
      while (filas.size > 0) await Promise.all(filas.values());
    },
  };
}

const ehTexto = (m: MensagemRecebida): boolean => (m.tipo ?? "texto") === "texto";

/** Textos seguidos viram um só. Áudio e foto continuam sozinhos, na ordem. */
export function juntar(mensagens: readonly MensagemRecebida[]): MensagemRecebida[] {
  const grupos: MensagemRecebida[][] = [];
  for (const mensagem of mensagens) {
    const ultimo = grupos.at(-1);
    if (ultimo !== undefined && ehTexto(mensagem) && ehTexto(ultimo[0]!)) ultimo.push(mensagem);
    else grupos.push([mensagem]);
  }

  return grupos.map((grupo) =>
    grupo.length === 1
      ? grupo[0]!
      : {
          ...grupo[0]!,
          texto: grupo.map((m) => m.texto).join("\n"),
          partes: grupo.map((m) => ({
            texto: m.texto,
            ...(m.idExterno === undefined ? {} : { idExterno: m.idExterno }),
          })),
        },
  );
}
