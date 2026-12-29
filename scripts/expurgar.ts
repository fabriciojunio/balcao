// Expurgo de retenção (LGPD), uma vez ao dia.
// Uso: TENANT_ATIVO=loja npm run expurgar [-- --simular]

import { abrirLoja, executar } from "./loja.js";

const simular = process.argv.includes("--simular");

await executar(async () => {
  const { slug, config, repositorios } = await abrirLoja();
  const dias = config.conformidade.retencao_conversas_dias;
  const corte = new Date(Date.now() - dias * 86_400_000);

  const r = await repositorios.titular.expurgar(corte, { simular });
  console.log(`Loja ${slug}: retenção de ${dias} dias, corte em ${corte.toISOString().slice(0, 10)}.`);
  console.log(`${r.conversas} conversas, ${r.mensagens} mensagens e ${r.contatos} contatos fora do prazo.`);
  console.log(simular ? "Modo simulação: nada foi alterado." : "Expurgo concluído.");
});
