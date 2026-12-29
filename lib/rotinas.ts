import type { Logger } from "./log.js";

/** Roda a tarefa em intervalo fixo, sem sobrepor execuções. Devolve como parar. */
export function agendar(nome: string, intervaloMs: number, tarefa: () => Promise<unknown>, log: Logger): () => void {
  let rodando = false;
  const alarme = setInterval(() => {
    if (rodando) return;
    rodando = true;
    void tarefa()
      .then((resultado) => log.info("rotina.concluida", { nome, resultado }))
      .catch((e: unknown) => log.error("rotina.falhou", { nome, motivo: (e as Error).message }))
      .finally(() => {
        rodando = false;
      });
  }, intervaloMs);
  alarme.unref();
  return () => clearInterval(alarme);
}
