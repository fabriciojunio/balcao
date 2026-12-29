import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Medidor } from "../../lib/observabilidade.js";

const resumo = (texto: string): Buffer => createHash("sha256").update(texto).digest();

/** Coleta do Prometheus. Sem token configurado, a rota nem existe. */
export function registrarRotaDeMetricas(app: FastifyInstance, medidor: Medidor, token: string | undefined): void {
  if (token === undefined) return;
  const esperado = resumo(`Bearer ${token}`);

  app.get("/metricas", async (requisicao, resposta) => {
    if (!timingSafeEqual(resumo(requisicao.headers.authorization ?? ""), esperado)) {
      return resposta.status(401).send({ erro: "token inválido" });
    }
    return resposta.type("text/plain; version=0.0.4; charset=utf-8").send(medidor.texto());
  });
}
