// O que todo script de operação precisa: a configuração e a loja no banco.

import { fileURLToPath } from "node:url";
import { bancoCompartilhado, repositoriosPrisma } from "../lib/adaptadores/prisma.js";
import { relogioDoSistema } from "../lib/portas.js";
import { carregarConfigDeArquivo } from "../lib/tenant/carregar.js";

export async function abrirLoja() {
  const slug = process.env.TENANT_ATIVO ?? "loja-exemplo";
  const caminho = fileURLToPath(new URL(`../config/tenants/${slug}.yml`, import.meta.url));
  const config = carregarConfigDeArquivo(caminho);
  if (!config.ok) throw new Error(`Configuração inválida: ${config.error.message}`);

  const db = bancoCompartilhado();
  const tenant = await db.tenant.findUnique({ where: { slug } });
  if (tenant === null) throw new Error(`Loja ${slug} não está cadastrada. Rode npm run db:seed.`);

  const repositorios = repositoriosPrisma({ db, tenantId: tenant.id, relogio: relogioDoSistema });
  return { slug, config: config.value, db, tenantId: tenant.id, repositorios };
}

/** Roda o script, fecha o banco e devolve código de erro quando falha. */
export async function executar(tarefa: () => Promise<void>): Promise<void> {
  try {
    await tarefa();
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await bancoCompartilhado().$disconnect();
  }
}
