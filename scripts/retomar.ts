// Retomada de quem consentiu e parou de responder.
// Uso: TENANT_ATIVO=loja npm run retomar [-- --simular]

import { canalComRepeticao } from "../lib/adaptadores/repeticao.js";
import { canalWhatsApp } from "../lib/adaptadores/whatsapp.js";
import { canalOficialConfigurado, validarEnv } from "../lib/env.js";
import { criarLogger } from "../lib/log.js";
import { relogioDoSistema } from "../lib/portas.js";
import { retomarConversas } from "../lib/retomada.js";
import { abrirLoja, executar } from "./loja.js";

const simular = process.argv.includes("--simular");
const env = validarEnv();
const log = criarLogger({ nivel: env.LOG_NIVEL });

await executar(async () => {
  if (!canalOficialConfigurado(env)) throw new Error("A retomada precisa das credenciais do WhatsApp no ambiente.");
  const { config, repositorios } = await abrirLoja();
  if (!config.retomada.ativa) throw new Error("A retomada está desligada na configuração da loja.");

  const canal = canalComRepeticao(
    canalWhatsApp({
      apiUrl: env.WHATSAPP_API_URL,
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
      token: env.WHATSAPP_TOKEN!,
      timeoutMs: env.MODELO_TIMEOUT_MS,
    }),
    { log },
  );
  const { retomadas, auditoria } = repositorios;
  const r = await retomarConversas({ config, retomadas, auditoria, canal, relogio: relogioDoSistema, log }, { simular });
  console.log(`${r.candidatas} conversas para retomar, ${r.enviadas} enviadas, ${r.falhas} falhas.`);
});
