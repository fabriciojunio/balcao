// Importa o CSV exportado pelo sistema da loja. Ou entra tudo, ou nada.
// Uso: npm run estoque:importar -- estoque.csv [--simular] [--zerar-ausentes]

import { readFileSync } from "node:fs";
import type { CategoriaProduto as CategoriaPrisma } from "@prisma/client";
import { CATEGORIA_PARA_BANCO } from "../lib/adaptadores/prisma.js";
import { lerEstoqueCsv } from "../lib/estoque-csv.js";
import { abrirLoja, executar } from "./loja.js";

const argumentos = process.argv.slice(2);
const arquivo = argumentos.find((a) => !a.startsWith("--"));

await executar(async () => {
  if (arquivo === undefined) throw new Error("Informe o arquivo: npm run estoque:importar -- estoque.csv");

  const lido = lerEstoqueCsv(readFileSync(arquivo, "utf8"));
  if (!lido.ok) {
    const problemas = (lido.error.detalhes?.problemas as string[] | undefined) ?? [];
    throw new Error([lido.error.message, ...problemas.slice(0, 30)].join("\n  "));
  }

  const { slug, db, tenantId } = await abrirLoja();
  const produtos = lido.value;
  const skus = produtos.map((p) => p.sku);
  const ausentes = { tenantId, ativo: true, sku: { notIn: skus }, quantidade: { gt: 0 } };
  const foraDoArquivo = await db.produto.count({ where: ausentes });
  const zerar = argumentos.includes("--zerar-ausentes");

  console.log(`Loja ${slug}: ${produtos.length} produtos no arquivo, ${foraDoArquivo} com estoque fora dele.`);
  if (argumentos.includes("--simular")) return console.log("Modo simulação: nada foi alterado.");

  const sincronizadoEm = new Date();
  await db.$transaction([
    ...produtos.map(({ sku, categoria, etiquetas, ...resto }) => {
      const dados = {
        ...resto,
        categoria: CATEGORIA_PARA_BANCO[categoria] as CategoriaPrisma,
        etiquetas: [...etiquetas],
        ativo: true,
        sincronizadoEm,
      };
      return db.produto.upsert({
        where: { tenantId_sku: { tenantId, sku } },
        create: { tenantId, sku, ...dados },
        update: dados,
      });
    }),
    ...(zerar ? [db.produto.updateMany({ where: ausentes, data: { quantidade: 0, sincronizadoEm } })] : []),
    db.registroAuditoria.create({
      data: { tenantId, tipo: "estoque_importado", detalhe: { produtos: produtos.length, zerados: zerar ? foraDoArquivo : 0 } },
    }),
  ]);
  console.log("Importação concluída.");
});
