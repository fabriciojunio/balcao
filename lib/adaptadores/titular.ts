// Direitos do titular e retenção no banco. O contato é anonimizado, e não
// apagado: a proposta continua explicável sem identificar ninguém.

import type { Prisma } from "@prisma/client";
import type { RepositorioRetomadas, RepositorioTitular } from "../portas.js";
import type { OpcoesPrisma } from "./prisma.js";
import type { EstadoConversa } from "../dominio/conversa.js";

/** Prazo de prova do que a loja ofereceu, descrito no LGPD.md. */
const ANOS_DE_PROVA = 5;

/** Eventos que carregam texto escrito pelo cliente. */
const AUDITORIA_COM_TEXTO = ["lead", "opt_out", "escalonamento"];

export function repositorioTitular(opcoes: OpcoesPrisma): RepositorioTitular {
  const { db, tenantId, relogio } = opcoes;

  const apagarConteudo = async (tx: Prisma.TransactionClient, conversaIds: string[]): Promise<number> => {
    const doTenant = { tenantId, conversaId: { in: conversaIds } };
    const { count } = await tx.mensagem.deleteMany({ where: { conversaId: { in: conversaIds } } });
    await tx.escalonamento.updateMany({ where: doTenant, data: { resumo: "(removido)" } });
    await tx.registroAuditoria.updateMany({
      where: { ...doTenant, tipo: { in: AUDITORIA_COM_TEXTO } },
      data: { detalhe: { removido: true } },
    });
    await tx.conversa.updateMany({
      where: { tenantId, id: { in: conversaIds } },
      data: { memoria: {}, estado: "ENCERRADA" },
    });
    return count;
  };

  // Um por um: o telefone é único na loja, então cada contato precisa do seu.
  const esconderContatos = async (tx: Prisma.TransactionClient, ids: readonly string[]): Promise<void> => {
    for (const id of ids) {
      await tx.contato.update({
        where: { id },
        data: {
          nome: null,
          telefone: `anonimizado-${id}`,
          aceitaContato: false,
          consentimentoEm: null,
          anonimizadoEm: relogio.agora(),
        },
      });
    }
  };

  return {
    async exportar(contatoId) {
      const contato = await db.contato.findFirst({
        where: { id: contatoId, tenantId },
        select: {
          telefone: true,
          nome: true,
          aceitaContato: true,
          consentimentoEm: true,
          criadoEm: true,
          conversas: {
            select: {
              estado: true,
              memoria: true,
              criadoEm: true,
              mensagens: { select: { direcao: true, texto: true, criadoEm: true }, orderBy: { criadoEm: "asc" } },
              avaliacoes: { select: { modeloDeclarado: true, respostas: true, valorApurado: true, criadoEm: true } },
              propostas: {
                select: {
                  precoProduto: true,
                  valorAparelhoUsado: true,
                  diferencaAPagar: true,
                  situacao: true,
                  validadeAte: true,
                  criadoEm: true,
                },
              },
            },
          },
        },
      });
      if (contato === null) return null;
      const { conversas, ...dados } = contato;
      return { geradoEm: relogio.agora(), valoresEm: "centavos de real", contato: dados, conversas };
    },

    async corrigirNome(contatoId, nome) {
      const { count } = await db.contato.updateMany({
        where: { id: contatoId, tenantId, anonimizadoEm: null },
        data: { nome },
      });
      return count > 0;
    },

    async anonimizar(contatoId) {
      return db.$transaction(async (tx) => {
        const contato = await tx.contato.findFirst({
          where: { id: contatoId, tenantId, anonimizadoEm: null },
          select: { conversas: { select: { id: true } } },
        });
        if (contato === null) return false;
        await apagarConteudo(tx, contato.conversas.map((c) => c.id));
        await esconderContatos(tx, [contatoId]);
        return true;
      });
    },

    async expurgar(corte, { simular }) {
      return db.$transaction(
        async (tx) => {
          // Sem mensagem e sem anotação, a conversa já foi expurgada antes.
          const vencidas = await tx.conversa.findMany({
            where: { tenantId, ultimaMensagemEm: { lt: corte }, mensagens: { some: {} } },
            select: { id: true },
          });
          const ids = vencidas.map((c) => c.id);
          const mensagens = await tx.mensagem.count({ where: { conversaId: { in: ids } } });
          // Quem voltou a falar com a loja dentro do prazo continua identificado.
          const contatos = await tx.contato.findMany({
            where: {
              tenantId,
              anonimizadoEm: null,
              criadoEm: { lt: corte },
              conversas: { every: { ultimaMensagemEm: { lt: corte } } },
            },
            select: { id: true },
          });
          const resultado = { conversas: ids.length, mensagens, contatos: contatos.length };
          if (simular) return resultado;

          await apagarConteudo(tx, ids);
          await esconderContatos(tx, contatos.map((c) => c.id));

          const fimDaProva = new Date(relogio.agora());
          fimDaProva.setFullYear(fimDaProva.getFullYear() - ANOS_DE_PROVA);
          const antigos = { tenantId, criadoEm: { lt: fimDaProva } };
          await tx.proposta.deleteMany({ where: antigos });
          await tx.registroAuditoria.deleteMany({ where: antigos });

          await tx.registroAuditoria.create({
            data: { tenantId, tipo: "expurgo_retencao", detalhe: { ...resultado, corte: corte.toISOString() } },
          });
          return resultado;
        },
        { timeout: 60_000 },
      );
    },
  };
}

export function repositorioRetomadas(opcoes: OpcoesPrisma): RepositorioRetomadas {
  const { db, tenantId, relogio } = opcoes;

  return {
    async paradas(antesDe, maximoRetomadas, limite) {
      const linhas = await db.conversa.findMany({
        where: {
          tenantId,
          estado: { notIn: ["RECEPCAO", "ATENDIMENTO_HUMANO", "ENCERRADA"] },
          ultimaMensagemEm: { lte: antesDe },
          retomadas: { lt: maximoRetomadas },
          contato: { aceitaContato: true, anonimizadoEm: null },
        },
        orderBy: { ultimaMensagemEm: "asc" },
        take: limite,
        include: { contato: { select: { telefone: true, nome: true, aceitaContato: true } } },
      });
      return linhas.map((c) => ({
        conversaId: c.id,
        telefone: c.contato.telefone,
        ...(c.contato.nome === null ? {} : { nome: c.contato.nome }),
        estado: c.estado.toLowerCase() as EstadoConversa,
        aceitaContato: c.contato.aceitaContato,
        retomadas: c.retomadas,
        retomadaEm: c.retomadaEm,
        ultimaMensagemEm: c.ultimaMensagemEm,
      }));
    },

    async registrar(conversaId, texto) {
      const agora = relogio.agora();
      await db.$transaction([
        db.conversa.update({
          where: { id: conversaId, tenantId },
          data: { retomadas: { increment: 1 }, retomadaEm: agora, ultimaMensagemEm: agora, estado: "RETOMADA" },
        }),
        db.mensagem.create({ data: { conversaId, direcao: "SAIDA", texto } }),
      ]);
    },
  };
}
