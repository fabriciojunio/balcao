// Estoque, política de preço e tabela de troca pelo painel.

import { analisarMoedaBR } from "../../lib/dinheiro.js";
import type { DependenciasOrquestrador } from "../../lib/orquestrador.js";
import type { GestaoPrecos } from "../../lib/precos.js";
import { paginaEstoque, paginaPrecos } from "../paginas-loja.js";
import { paginaLogin } from "../paginas.js";
import { exigirGestao, type Acesso } from "./acesso.js";
import { politicaDoFormulario } from "./formulario-politica.js";

export interface OpcoesLoja {
  readonly deps: DependenciasOrquestrador;
  readonly precos: GestaoPrecos;
}

type Corpo = Readonly<Record<string, string | undefined>>;

const LIMITE_DE_PRODUTOS = 500;

export function registrarRotasDaLoja(acesso: Acesso, { deps, precos }: OpcoesLoja): void {
  const { app, html } = acesso;

  const verPrecos = async (avisos: readonly string[] = []): Promise<string> =>
    paginaPrecos(precos.atual(), await deps.tabelaTroca.listar(), avisos);
  const verEstoque = async (aviso?: string): Promise<string> =>
    paginaEstoque(await deps.estoque.listar(LIMITE_DE_PRODUTOS), deps.config.estoque.conector, aviso);

  app.get("/painel/estoque", async (requisicao, resposta) => {
    if (acesso.autenticado(requisicao) === null) return html(resposta, paginaLogin(), 401);
    return html(resposta, await verEstoque());
  });

  app.post("/painel/estoque", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const { id, quantidade, preco } = requisicao.body as Corpo;
    const precoTabela = analisarMoedaBR(preco ?? "");
    if (id === undefined || !/^\d{1,6}$/.test(quantidade ?? "") || precoTabela === null || precoTabela <= 0) {
      return html(resposta, await verEstoque("Confira a quantidade e o preço."), 422);
    }

    const dados = { quantidade: Number(quantidade), precoTabela };
    if (!(await deps.estoque.ajustar(id, dados))) return resposta.status(404).send("produto não encontrado");
    await deps.auditoria.registrar("estoque_ajustado", { produtoId: id, ...dados, por: usuario.id });
    return resposta.redirect("/painel/estoque", 303);
  });

  app.get("/painel/precos", async (requisicao, resposta) => {
    if (exigirGestao(acesso, requisicao, resposta) === null) return resposta;
    return html(resposta, await verPrecos());
  });

  app.post("/painel/precos", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const publicada = await precos.publicar(
      politicaDoFormulario(requisicao.body as Corpo, precos.atual().conteudo),
      usuario.id,
    );
    if (!publicada.ok) {
      const problemas = publicada.error.detalhes?.problemas as string[] | undefined;
      return html(resposta, await verPrecos(problemas ?? [publicada.error.message]), 422);
    }
    await deps.auditoria.registrar("politica_publicada", { versao: publicada.value.versao, por: usuario.id });
    return resposta.redirect("/painel/precos", 303);
  });

  app.post("/painel/troca", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const corpo = requisicao.body as Corpo;
    const modelo = (corpo.modelo ?? "").trim().slice(0, 80);
    const valorBase = analisarMoedaBR(corpo.valor ?? "");
    if (modelo.length < 2 || valorBase === null || valorBase <= 0) {
      return html(resposta, await verPrecos(["Confira o modelo e o valor da troca."]), 422);
    }
    await deps.tabelaTroca.salvar(modelo, valorBase);
    await deps.auditoria.registrar("tabela_troca_alterada", { modelo, valorBase, por: usuario.id });
    return resposta.redirect("/painel/precos", 303);
  });

  app.post("/painel/troca/remover", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const { modelo } = requisicao.body as Corpo;
    if (modelo !== undefined) {
      await deps.tabelaTroca.desativar(modelo);
      await deps.auditoria.registrar("tabela_troca_alterada", { modelo, removido: true, por: usuario.id });
    }
    return resposta.redirect("/painel/precos", 303);
  });
}
