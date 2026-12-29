// Direitos do titular pelo painel. Só dono e gerente, e tudo fica na trilha.

import type { DependenciasOrquestrador } from "../../lib/orquestrador.js";
import type { RepositorioTitular } from "../../lib/portas.js";
import { exigirGestao, type Acesso } from "./acesso.js";

const CONFIRMACAO = "ELIMINAR";

export interface OpcoesTitular {
  readonly deps: DependenciasOrquestrador;
  readonly titular: RepositorioTitular;
}

type Corpo = Readonly<Record<string, string | undefined>>;

export function registrarRotasDoTitular(acesso: Acesso, { deps, titular }: OpcoesTitular): void {
  const { app } = acesso;
  const conversa = (id: string | undefined): string => `/painel/conversa/${encodeURIComponent(id ?? "")}`;

  app.get("/painel/titular/:id/exportar", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const { id } = requisicao.params as { id: string };
    const dados = await titular.exportar(id);
    if (dados === null) return resposta.status(404).send("cliente não encontrado");

    await deps.auditoria.registrar("titular_exportacao", { contatoId: id, por: usuario.id });
    return resposta
      .header("content-disposition", 'attachment; filename="dados-do-cliente.json"')
      .header("cache-control", "no-store")
      .type("application/json; charset=utf-8")
      .send(JSON.stringify(dados, null, 2));
  });

  app.post("/painel/titular/nome", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const { contatoId, conversaId, nome } = requisicao.body as Corpo;
    const limpo = (nome ?? "").trim().slice(0, 120);
    if (contatoId !== undefined && limpo !== "" && (await titular.corrigirNome(contatoId, limpo))) {
      await deps.auditoria.registrar("titular_correcao", { contatoId, campo: "nome", por: usuario.id });
    }
    return resposta.redirect(conversa(conversaId), 303);
  });

  app.post("/painel/titular/anonimizar", async (requisicao, resposta) => {
    const usuario = exigirGestao(acesso, requisicao, resposta);
    if (usuario === null) return resposta;

    const { contatoId, conversaId, confirmacao } = requisicao.body as Corpo;
    if (contatoId === undefined || confirmacao?.trim() !== CONFIRMACAO) {
      return resposta.redirect(conversa(conversaId), 303);
    }
    if (await titular.anonimizar(contatoId)) {
      await deps.auditoria.registrar("titular_eliminacao", { contatoId, por: usuario.id });
    }
    return resposta.redirect("/painel", 303);
  });
}
