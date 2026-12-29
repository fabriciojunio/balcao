// Ponto de entrada: decide qual banco, canal e runtime de modelo entram na
// montagem, a partir do ambiente e da configuração da loja.

import { fileURLToPath } from "node:url";
import { canalWhatsApp } from "../lib/adaptadores/whatsapp.js";
import { bancoCompartilhado, repositoriosPrisma } from "../lib/adaptadores/prisma.js";
import { canalComRepeticao } from "../lib/adaptadores/repeticao.js";
import { canalOficialConfigurado, validarEnv } from "../lib/env.js";
import { criarLogger } from "../lib/log.js";
import { comContingencia, criarCliente } from "../lib/modelo/index.js";
import { montarOrquestrador } from "../lib/montagem.js";
import { auditoriaMedida, criarMedidor, modeloMedido } from "../lib/observabilidade.js";
import { escalonamentosComAviso } from "../lib/plantao.js";
import { relogioDoSistema, type Canal } from "../lib/portas.js";
import { criarGestaoPrecos } from "../lib/precos.js";
import { retomarConversas } from "../lib/retomada.js";
import { agendar } from "../lib/rotinas.js";
import { carregarConfigDeArquivo } from "../lib/tenant/carregar.js";
import { criarServidor } from "./servidor.js";

const env = validarEnv();
const log = criarLogger({ nivel: env.LOG_NIVEL });

const caminhoConfig = fileURLToPath(
  new URL(`../config/tenants/${env.TENANT_ATIVO}.yml`, import.meta.url),
);
const config = carregarConfigDeArquivo(caminhoConfig);
if (!config.ok) {
  log.error("config.invalida", { motivo: config.error.message, detalhes: config.error.detalhes });
  process.exit(1);
}

if (env.DATABASE_URL === undefined) {
  log.error("config.sem_banco", { dica: "defina DATABASE_URL no .env" });
  process.exit(1);
}

const db = bancoCompartilhado();
const tenant = await db.tenant.findUnique({ where: { slug: config.value.tenant.slug } });
if (tenant === null) {
  log.error("tenant.nao_cadastrado", { slug: config.value.tenant.slug, dica: "rode npm run db:seed" });
  process.exit(1);
}

const repositorios = repositoriosPrisma({ db, tenantId: tenant.id, relogio: relogioDoSistema });

const primario = criarCliente(config.value.modelo.primario, {
  baseUrl: env.MODELO_BASE_URL,
  timeoutMs: env.MODELO_TIMEOUT_MS,
});
const modelo =
  config.value.modelo.contingencia === undefined
    ? primario
    : comContingencia(
        primario,
        criarCliente(config.value.modelo.contingencia, {
          baseUrl: env.MODELO_CONTINGENCIA_BASE_URL ?? env.MODELO_BASE_URL,
          timeoutMs: env.MODELO_TIMEOUT_MS,
          ...(env.MODELO_CONTINGENCIA_API_KEY === undefined
            ? {}
            : { apiKey: env.MODELO_CONTINGENCIA_API_KEY }),
        }),
        log,
      );

const canalMemoria: Canal = {
  nome: "simulador",
  async enviar() {
    return { ok: true as const, value: { idExterno: "" } };
  },
};

const canal: Canal =
  config.value.canal.provedor === "meta_cloud_api" && canalOficialConfigurado(env)
    ? canalComRepeticao(
        canalWhatsApp({
          apiUrl: env.WHATSAPP_API_URL,
          phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
          token: env.WHATSAPP_TOKEN!,
          timeoutMs: env.MODELO_TIMEOUT_MS,
        }),
        { log },
      )
    : canalMemoria;

if (config.value.canal.provedor === "meta_cloud_api" && canal.nome === "simulador") {
  log.warn("canal.credenciais_ausentes", { dica: "o servidor sobe, mas não fala com a Meta" });
}

const medidor = criarMedidor();
const auditoria = auditoriaMedida(repositorios.auditoria, medidor);
const precos = await criarGestaoPrecos(config.value, repositorios.politicas);

const agente = { ativo: env.AGENTE_ATIVO === "true" };

const deps = montarOrquestrador({
  config: config.value,
  repositorios: {
    estoque: repositorios.estoque,
    tabelaTroca: repositorios.tabelaTroca,
    conversas: repositorios.conversas,
    avaliacoes: repositorios.avaliacoes,
    propostas: repositorios.propostas,
    leads: repositorios.leads,
    escalonamentos: escalonamentosComAviso(repositorios.escalonamentos, {
      config: config.value,
      canal,
      relogio: relogioDoSistema,
      log,
    }),
    auditoria,
  },
  modelo: modeloMedido(modelo, medidor),
  precos,
  canal,
  relogio: relogioDoSistema,
  log,
  agenteAtivo: () => agente.ativo,
});

const servidor = criarServidor({
  env,
  deps,
  usuarios: repositorios.usuarios,
  metricas: repositorios.metricas,
  titular: repositorios.titular,
  precos,
  medidor,
  log,
  agente,
});

await servidor.listen({ port: env.PORTA, host: "0.0.0.0" });
log.info("servidor.no_ar", {
  porta: env.PORTA,
  tenant: config.value.tenant.slug,
  canal: canal.nome,
  modelo: modelo.versao,
});

const UMA_HORA_MS = 3_600_000;
const paradas =
  env.ROTINAS_INTERNAS === "false"
    ? []
    : [
        agendar(
          "expurgo",
          24 * UMA_HORA_MS,
          () => {
            const dias = config.value.conformidade.retencao_conversas_dias;
            const corte = new Date(Date.now() - dias * 24 * UMA_HORA_MS);
            return repositorios.titular.expurgar(corte, { simular: false });
          },
          log,
        ),
        agendar(
          "retomada",
          UMA_HORA_MS,
          () =>
            retomarConversas({
              config: config.value,
              retomadas: repositorios.retomadas,
              auditoria,
              canal,
              relogio: relogioDoSistema,
              log,
            }),
          log,
        ),
      ];

for (const sinal of ["SIGINT", "SIGTERM"] as const) {
  process.on(sinal, () => {
    log.info("servidor.encerrando", { sinal });
    paradas.forEach((parar) => parar());
    void (async () => {
      await servidor.close();
      // Não derruba conversa no meio: espera o que já estava sendo atendido.
      await servidor.aguardarProcessamento();
      await db.$disconnect();
      process.exit(0);
    })();
  });
}
