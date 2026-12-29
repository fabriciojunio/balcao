// Métricas no formato do Prometheus, sem dependência. Entram por decorador: o
// orquestrador não sabe que está sendo medido. Telefone, nome e texto de
// cliente nunca viram rótulo.

import type { ClienteModelo, RepositorioAuditoria } from "./portas.js";

const FAIXAS_SEGUNDOS = [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];

type Rotulos = Readonly<Record<string, string>>;

export interface Medidor {
  contar(nome: string, rotulos?: Rotulos): void;
  observar(nome: string, segundos: number, rotulos?: Rotulos): void;
  texto(): string;
}

function formatar(rotulos: Rotulos): string {
  const pares = Object.entries(rotulos).map(
    ([k, v]) => `${k}="${v.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`,
  );
  return pares.length === 0 ? "" : `{${pares.join(",")}}`;
}

export function criarMedidor(): Medidor {
  const contadores = new Map<string, Map<string, number>>();
  const duracoes = new Map<string, Map<string, { rotulos: Rotulos; faixas: number[]; soma: number; total: number }>>();

  return {
    contar(nome, rotulos = {}) {
      const serie = contadores.get(nome) ?? new Map<string, number>();
      const chave = formatar(rotulos);
      serie.set(chave, (serie.get(chave) ?? 0) + 1);
      contadores.set(nome, serie);
    },

    observar(nome, segundos, rotulos = {}) {
      const serie = duracoes.get(nome) ?? new Map();
      const chave = formatar(rotulos);
      const d = serie.get(chave) ?? { rotulos, faixas: FAIXAS_SEGUNDOS.map(() => 0), soma: 0, total: 0 };
      FAIXAS_SEGUNDOS.forEach((limite, i) => {
        if (segundos <= limite) d.faixas[i] += 1;
      });
      d.soma += segundos;
      d.total += 1;
      serie.set(chave, d);
      duracoes.set(nome, serie);
    },

    texto() {
      const linhas: string[] = [];
      for (const [nome, serie] of contadores) {
        linhas.push(`# TYPE ${nome} counter`);
        for (const [rotulos, valor] of serie) linhas.push(`${nome}${rotulos} ${valor}`);
      }
      for (const [nome, serie] of duracoes) {
        linhas.push(`# TYPE ${nome} histogram`);
        for (const [chave, d] of serie) {
          FAIXAS_SEGUNDOS.forEach((limite, i) => {
            linhas.push(`${nome}_bucket${formatar({ ...d.rotulos, le: String(limite) })} ${d.faixas[i]}`);
          });
          linhas.push(`${nome}_bucket${formatar({ ...d.rotulos, le: "+Inf" })} ${d.total}`);
          linhas.push(`${nome}_sum${chave} ${d.soma}`, `${nome}_count${chave} ${d.total}`);
        }
      }
      return `${linhas.join("\n")}\n`;
    },
  };
}

/** Todo evento de auditoria vira contador: bloqueio, escalonamento, falha de envio. */
export function auditoriaMedida(auditoria: RepositorioAuditoria, medidor: Medidor): RepositorioAuditoria {
  return {
    listar: (limite) => auditoria.listar(limite),
    async registrar(tipo, detalhe, conversaId) {
      medidor.contar("balcao_eventos_total", {
        tipo,
        ...(tipo === "escalonamento" ? { motivo: String(detalhe.motivo) } : {}),
      });
      await auditoria.registrar(tipo, detalhe, conversaId);
    },
  };
}

export function modeloMedido(modelo: ClienteModelo, medidor: Medidor): ClienteModelo {
  return {
    nome: modelo.nome,
    versao: modelo.versao,
    async gerar(entrada) {
      const inicio = performance.now();
      const saida = await modelo.gerar(entrada);
      medidor.observar("balcao_modelo_duracao_segundos", (performance.now() - inicio) / 1000, {
        resultado: saida.ok ? "ok" : "falha",
      });
      return saida;
    },
  };
}
