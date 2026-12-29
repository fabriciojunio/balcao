// Retenção, direitos do titular, retomada e política no banco de verdade.
// A unicidade do telefone e o isolamento entre lojas só aparecem aqui.

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { repositoriosPrisma } from "../../lib/adaptadores/prisma.js";
import { reais } from "../../lib/dinheiro.js";
import type { Relogio } from "../../lib/portas.js";
import { criarGestaoPrecos } from "../../lib/precos.js";
import { config } from "../fixtures.js";

const db = new PrismaClient();
const AGORA = new Date("2026-08-03T14:00:00.000Z");
const relogio: Relogio = { agora: () => AGORA };
const haDias = (dias: number): Date => new Date(AGORA.getTime() - dias * 86_400_000);
const CORTE = haDias(365);

type Repositorios = ReturnType<typeof repositoriosPrisma>;
let loja: Repositorios;
let outra: Repositorios;
let lojaId: string;

async function limpar(): Promise<void> {
  await db.registroAuditoria.deleteMany();
  await db.proposta.deleteMany();
  await db.politicaPreco.deleteMany();
  await db.tenant.deleteMany();
}

async function conversaAntiga(repos: Repositorios, telefone: string, dias: number) {
  const c = await repos.conversas.abrirOuRecuperar(telefone, "Ana");
  await repos.conversas.registrarMensagem(c.id, "entrada", "meu CPF está aqui");
  await repos.escalonamentos.criar(c.id, "pedido_do_cliente", "meu CPF está aqui");
  await repos.leads.registrar({ conversaId: c.id, interesse: "falou o CPF", aceitaContato: true });
  await db.conversa.update({
    where: { id: c.id },
    data: { ultimaMensagemEm: haDias(dias), criadoEm: haDias(dias), memoria: { obs: "CPF" }, estado: "NEGOCIACAO" },
  });
  await db.contato.update({ where: { id: c.contatoId }, data: { criadoEm: haDias(dias) } });
  return c;
}

beforeEach(async () => {
  await limpar();
  const criar = (slug: string) => db.tenant.create({ data: { slug, nomeExibicao: slug, configuracao: {} } });
  const [a, b] = [await criar("operacao-a"), await criar("operacao-b")];
  lojaId = a.id;
  loja = repositoriosPrisma({ db, tenantId: a.id, relogio });
  outra = repositoriosPrisma({ db, tenantId: b.id, relogio });
});

afterAll(async () => {
  await limpar();
  await db.$disconnect();
});

describe("expurgo", () => {
  it("anonimiza vários contatos de uma vez e não deixa texto do cliente em lugar nenhum", async () => {
    for (const fim of ["1", "2", "3"]) await conversaAntiga(loja, `551490000000${fim}`, 400);

    expect(await loja.titular.expurgar(CORTE, { simular: true })).toEqual({ conversas: 3, mensagens: 3, contatos: 3 });
    expect(await db.mensagem.count()).toBe(3);

    await loja.titular.expurgar(CORTE, { simular: false });
    const contatos = await db.contato.findMany();
    expect(new Set(contatos.map((c) => c.telefone)).size).toBe(3);
    expect(contatos.every((c) => c.nome === null && c.telefone.startsWith("anonimizado-"))).toBe(true);

    const tudo = JSON.stringify([
      await db.mensagem.findMany(),
      await db.conversa.findMany(),
      await db.escalonamento.findMany(),
      await db.registroAuditoria.findMany(),
    ]);
    expect(tudo).not.toContain("CPF");
    expect(await loja.titular.expurgar(CORTE, { simular: true })).toEqual({ conversas: 0, mensagens: 0, contatos: 0 });
  });

  it("preserva quem voltou a falar dentro do prazo e a outra loja", async () => {
    const antiga = await conversaAntiga(loja, "5514900000001", 400);
    await db.conversa.update({ where: { id: antiga.id }, data: { estado: "ENCERRADA" } });
    const nova = await loja.conversas.abrirOuRecuperar("5514900000001");
    await loja.conversas.registrarMensagem(nova.id, "entrada", "voltei");
    await db.conversa.update({ where: { id: nova.id }, data: { ultimaMensagemEm: haDias(1) } });
    await conversaAntiga(outra, "5514900000001", 400);

    expect(await loja.titular.expurgar(CORTE, { simular: false })).toEqual({ conversas: 1, mensagens: 1, contatos: 0 });
    expect((await loja.conversas.porId(nova.id))?.telefone).toBe("5514900000001");
    expect(await db.mensagem.count()).toBe(2);
  });
});

describe("direitos do titular", () => {
  it("não alcança cliente de outra loja", async () => {
    const c = await conversaAntiga(outra, "5514900000009", 1);
    expect(await loja.titular.exportar(c.contatoId)).toBeNull();
    expect(await loja.titular.corrigirNome(c.contatoId, "X")).toBe(false);
    expect(await loja.titular.anonimizar(c.contatoId)).toBe(false);
    expect(JSON.stringify(await outra.titular.exportar(c.contatoId))).toContain("meu CPF está aqui");
  });

  it("elimina mantendo a proposta", async () => {
    const c = await conversaAntiga(loja, "5514900000009", 1);
    const p = await proposta(loja, c.id);
    expect(await loja.titular.anonimizar(c.contatoId)).toBe(true);
    expect(await loja.titular.anonimizar(c.contatoId)).toBe(false);
    expect(await loja.propostas.porId(p.id)).not.toBeNull();
    expect(await db.mensagem.count()).toBe(0);
  });
});

const proposta = (repos: Repositorios, conversaId: string, politicaId?: string) =>
  repos.propostas.criar({
    conversaId,
    precoProduto: reais(1000),
    valorAparelhoUsado: 0,
    diferencaAPagar: reais(1000),
    exigeAprovacaoHumana: true,
    situacao: "aguardando_aprovacao",
    validadeAte: AGORA,
    versaoModelo: "m",
    versaoPrompt: "p",
    ...(politicaId === undefined ? {} : { politicaId }),
  });

describe("isolamento nas ações do painel", () => {
  it("uma loja não aprova nem assume o que é da outra", async () => {
    const c = await outra.conversas.abrirOuRecuperar("5514900000005");
    const p = await proposta(outra, c.id);
    const e = await outra.escalonamentos.criar(c.id, "pedido_do_cliente", "x");

    expect(await loja.propostas.aprovar(p.id, "u")).toBeNull();
    await loja.escalonamentos.assumir(e.id, "u");
    await expect(loja.conversas.atualizar(c.id, { estado: "encerrada" })).rejects.toThrow();
    expect(await outra.propostas.listarPendentes(5)).toHaveLength(1);
    expect(await outra.escalonamentos.listarAbertos(5)).toHaveLength(1);
  });
});

describe("política publicada", () => {
  it("numera as versões, sobrevive ao reinício e fica gravada na proposta", async () => {
    const precos = await criarGestaoPrecos(config, loja.politicas);
    await precos.publicar({ ...config.politica_preco, margem_minima_percentual: 11 }, "u");
    await precos.publicar({ ...config.politica_preco, margem_minima_percentual: 14 }, "u");

    const depois = await criarGestaoPrecos(config, loja.politicas);
    expect(depois.atual().versao).toBe(2);
    expect(depois.politica().margemMinimaPercentual).toBe(14);
    expect((await criarGestaoPrecos(config, outra.politicas)).atual().versao).toBe(0);

    const c = await loja.conversas.abrirOuRecuperar("5514900000007");
    const p = await proposta(loja, c.id, depois.atual().id);
    expect((await db.proposta.findUniqueOrThrow({ where: { id: p.id } })).politicaId).toBe(depois.atual().id);
  });
});

describe("retomada", () => {
  it("lista só quem consentiu e conta cada envio", async () => {
    const sim = await conversaAntiga(loja, "5514900000001", 2);
    const nao = await conversaAntiga(loja, "5514900000002", 2);
    await loja.leads.registrar({ conversaId: nao.id, interesse: "x", aceitaContato: false });

    const paradas = await loja.retomadas.paradas(haDias(1), 2, 10);
    expect(paradas.map((p) => p.conversaId)).toEqual([sim.id]);

    await loja.retomadas.registrar(sim.id, "(retomada)");
    const linha = await db.conversa.findUniqueOrThrow({ where: { id: sim.id } });
    expect(linha).toMatchObject({ retomadas: 1, estado: "RETOMADA", tenantId: lojaId });
    expect(await loja.retomadas.paradas(haDias(1), 2, 10)).toHaveLength(0);
  });
});
