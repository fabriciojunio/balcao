// Páginas do painel. HTML gerado no servidor, sem build e sem JavaScript de
// cliente.

import { formatarBRL } from "../lib/dinheiro.js";
import type { ConversaRegistro, MensagemRegistro, Metricas, PropostaRegistro } from "../lib/portas.js";

const ESTILO = `
:root{color-scheme:light dark;--linha:#c9d4d2;--fundo:#f1f4f3;--cartao:#fff;--tinta:#17262a;--acento:#0b6e63;--alerta:#a75b12}
@media(prefers-color-scheme:dark){:root{--linha:#274043;--fundo:#0b1416;--cartao:#121f22;--tinta:#dce7e5;--acento:#4fc4b2;--alerta:#e0a163}}
*{box-sizing:border-box}
body{margin:0;background:var(--fundo);color:var(--tinta);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
header{border-bottom:2px solid var(--tinta);padding:16px 24px;display:flex;gap:24px;align-items:center;flex-wrap:wrap}
header b{font-size:18px}
a{color:var(--acento)}
nav{display:flex;flex-wrap:wrap;gap:4px 16px}
nav a{text-decoration:none;padding:4px 0}
main{max-width:1000px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 16px}
h2{font-size:16px;margin:28px 0 12px}
table{width:100%;border-collapse:collapse;background:var(--cartao);border:1px solid var(--linha);font-size:14px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--linha);vertical-align:top}
th{font-size:11px;letter-spacing:.1em;text-transform:uppercase;opacity:.7}
tr:last-child td{border-bottom:none}
form{display:inline}
button{font:inherit;padding:6px 12px;border:1px solid var(--acento);background:transparent;color:var(--acento);cursor:pointer}
button.perigo{border-color:var(--alerta);color:var(--alerta)}
input{font:inherit;padding:8px;border:1px solid var(--linha);background:var(--cartao);color:var(--tinta);width:100%;max-width:320px}
.campo{margin-bottom:12px}
.chip{display:inline-block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;padding:2px 8px;border:1px solid var(--linha)}
.msg{margin:0 0 8px;padding:8px 12px;border-left:3px solid var(--linha);background:var(--cartao)}
.msg.saida{border-left-color:var(--acento)}
.vazio{opacity:.6;padding:16px 0}
.campo small{display:block;margin-top:4px;opacity:.75}
@media(max-width:640px){
header,main{padding:16px}
table{display:block;overflow-x:auto}
.estoque thead{display:none}
.estoque,.estoque tbody{display:block}
.estoque tr{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;padding:12px;border-bottom:1px solid var(--linha)}
.estoque td{padding:0;border:0}
.estoque td:first-child{grid-column:1/-1;font-weight:600}
.estoque td[data-rotulo]::before{content:attr(data-rotulo);display:block;font-size:12px;opacity:.75}
.estoque button{padding:8px 12px}
}
`;

export function pagina(titulo: string, corpo: string, navegacao = true): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${escapar(titulo)} - Balcão</title><style>${ESTILO}</style></head><body>
${navegacao ? `<header><b>Balcão</b><nav><a href="/painel">Conversas</a><a href="/painel/propostas">Propostas</a><a href="/painel/estoque">Estoque</a><a href="/painel/precos">Preços</a><a href="/painel/metricas">Métricas</a><a href="/painel/auditoria">Auditoria</a></nav></header>` : ""}
<main>${corpo}</main></body></html>`;
}

export function escapar(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function paginaLogin(erro?: string): string {
  return pagina(
    "Entrar",
    `<h1>Painel da loja</h1>
${erro === undefined ? "" : `<p class="chip">${escapar(erro)}</p>`}
<form method="post" action="/painel/entrar">
  <div class="campo"><label>E-mail<br><input name="email" type="email" required autofocus></label></div>
  <div class="campo"><label>Senha<br><input name="senha" type="password" required></label></div>
  <button type="submit">Entrar</button>
</form>`,
    false,
  );
}

export interface DadosFila {
  readonly conversas: readonly ConversaRegistro[];
  readonly escalonamentos: ReadonlyArray<{ id: string; conversaId: string; motivo: string; resumo: string }>;
  readonly agenteAtivo: boolean;
}

export function paginaFila(dados: DadosFila): string {
  const interruptor = `
<h2>Agente</h2>
<p>Situação: <span class="chip">${dados.agenteAtivo ? "ligado" : "desligado"}</span></p>
<form method="post" action="/painel/agente">
  <input type="hidden" name="ativo" value="${dados.agenteAtivo ? "false" : "true"}">
  <button type="submit" class="${dados.agenteAtivo ? "perigo" : ""}">
    ${dados.agenteAtivo ? "Desligar agente e passar tudo para humano" : "Ligar agente"}
  </button>
</form>`;

  const pendentes =
    dados.escalonamentos.length === 0
      ? '<p class="vazio">Nenhuma conversa esperando atendimento.</p>'
      : `<table><thead><tr><th>Motivo</th><th>Resumo</th><th></th></tr></thead><tbody>${dados.escalonamentos
          .map(
            (e) => `<tr><td><span class="chip">${escapar(e.motivo)}</span></td><td>${escapar(e.resumo)}</td>
<td><form method="post" action="/painel/assumir"><input type="hidden" name="id" value="${escapar(e.id)}">
<input type="hidden" name="conversaId" value="${escapar(e.conversaId)}">
<button type="submit">Assumir</button></form>
<a href="/painel/conversa/${escapar(e.conversaId)}">abrir</a></td></tr>`,
          )
          .join("")}</tbody></table>`;

  const ativas =
    dados.conversas.length === 0
      ? '<p class="vazio">Nenhuma conversa ainda.</p>'
      : `<table><thead><tr><th>Telefone</th><th>Estado</th><th>Rodadas</th><th>Última mensagem</th><th></th></tr></thead><tbody>${dados.conversas
          .map(
            (c) => `<tr><td>${escapar(c.telefone)}</td><td><span class="chip">${escapar(c.estado)}</span></td>
<td>${c.rodadasNegociacao}</td><td>${c.ultimaMensagemEm.toLocaleString("pt-BR")}</td>
<td><a href="/painel/conversa/${escapar(c.id)}">abrir</a></td></tr>`,
          )
          .join("")}</tbody></table>`;

  return pagina("Conversas", `<h1>Conversas</h1>${interruptor}<h2>Esperando um vendedor</h2>${pendentes}<h2>Todas</h2>${ativas}`);
}

export function paginaSemPermissao(): string {
  return pagina("Sem permissão", "<h1>Sem permissão</h1><p>Esta ação é do dono ou do gerente da loja.</p>");
}

function privacidade(conversa: ConversaRegistro): string {
  const contato = `<input type="hidden" name="contatoId" value="${escapar(conversa.contatoId)}">
<input type="hidden" name="conversaId" value="${escapar(conversa.id)}">`;
  return `<h2>Dados do cliente</h2>
<form method="post" action="/painel/titular/nome">${contato}
  <div class="campo"><label>Nome<br><input name="nome" maxlength="120" required value="${escapar(conversa.nomeContato ?? "")}"></label></div>
  <button type="submit">Corrigir nome</button>
</form>
<h2>Pedido do titular (LGPD)</h2>
<p><a href="/painel/titular/${escapar(conversa.contatoId)}/exportar">Baixar todos os dados deste cliente</a></p>
<form method="post" action="/painel/titular/anonimizar">${contato}
  <p>Apaga as mensagens e tira nome e telefone. A proposta fica, sem identificar a pessoa. Não tem volta.</p>
  <div class="campo"><label>Digite ELIMINAR para confirmar<br><input name="confirmacao" required autocomplete="off"></label></div>
  <button type="submit" class="perigo">Eliminar dados do cliente</button>
</form>`;
}

export function paginaConversa(
  conversa: ConversaRegistro,
  mensagens: readonly MensagemRegistro[],
  gestao = false,
): string {
  const corpo = mensagens
    .map(
      (m) =>
        `<p class="msg ${m.direcao === "saida" ? "saida" : ""}"><small>${m.criadoEm.toLocaleString("pt-BR")}</small><br>${escapar(m.texto)}</p>`,
    )
    .join("");

  const anotacoes = Object.entries(conversa.memoria)
    .map(([k, v]) => `<tr><td>${escapar(k)}</td><td>${escapar(v)}</td></tr>`)
    .join("");

  return pagina(
    `Conversa ${conversa.telefone}`,
    `<h1>${escapar(conversa.telefone)}</h1>
<p><span class="chip">${escapar(conversa.estado)}</span> rodadas: ${conversa.rodadasNegociacao} · bloqueios do auditor: ${conversa.falhasAuditor}</p>
<form method="post" action="/painel/devolver"><input type="hidden" name="conversaId" value="${escapar(conversa.id)}">
<button type="submit">Devolver ao agente</button></form>
<h2>Mensagens</h2>${corpo || '<p class="vazio">Sem mensagens.</p>'}
<h2>Anotações</h2>${anotacoes === "" ? '<p class="vazio">Nenhuma.</p>' : `<table>${anotacoes}</table>`}
${gestao ? privacidade(conversa) : ""}`,
  );
}

export function paginaPropostas(propostas: readonly PropostaRegistro[]): string {
  const corpo =
    propostas.length === 0
      ? '<p class="vazio">Nenhuma proposta esperando aprovação.</p>'
      : `<table><thead><tr><th>Produto</th><th>Usado</th><th>Diferença</th><th>Validade</th><th></th></tr></thead><tbody>${propostas
          .map(
            (p) => `<tr><td>${formatarBRL(p.precoProduto)}</td><td>${formatarBRL(p.valorAparelhoUsado)}</td>
<td>${formatarBRL(p.diferencaAPagar)}</td><td>${p.validadeAte.toLocaleString("pt-BR")}</td>
<td><form method="post" action="/painel/aprovar"><input type="hidden" name="id" value="${escapar(p.id)}">
<button type="submit">Aprovar</button></form></td></tr>`,
          )
          .join("")}</tbody></table>`;

  return pagina("Propostas", `<h1>Propostas aguardando aprovação</h1>${corpo}`);
}

export function paginaMetricas(m: Metricas): string {
  const motivos = Object.entries(m.escalonamentos);
  const espera =
    m.medianaAteHumanoSegundos === null ? "sem amostra" : `${m.medianaAteHumanoSegundos}s`;

  const linhas: Array<[string, string]> = [
    ["Conversas no período", String(m.conversas)],
    ["Resolvidas sem vendedor", String(m.conversasContidas)],
    ["Taxa de contenção", `${m.taxaContencao}%`],
    ["Propostas emitidas", String(m.propostas)],
    ["Bloqueios do auditor", String(m.bloqueiosAuditor)],
    ["Mensagens que não chegaram ao cliente", String(m.falhasDeEnvio)],
    ["Mediana até o vendedor assumir", espera],
    ["Esperas acima de 60s", String(m.acimaDe60Segundos)],
  ];

  return pagina(
    "Métricas",
    `<h1>Métricas desde ${m.desde.toLocaleDateString("pt-BR")}</h1>
<table>${linhas.map(([r, v]) => `<tr><td>${escapar(r)}</td><td><b>${escapar(v)}</b></td></tr>`).join("")}</table>
<h2>Por que a conversa foi para um vendedor</h2>
${
  motivos.length === 0
    ? '<p class="vazio">Nenhum escalonamento no período.</p>'
    : `<table><thead><tr><th>Motivo</th><th>Quantidade</th></tr></thead><tbody>${motivos
        .map(([motivo, qtd]) => `<tr><td><span class="chip">${escapar(motivo)}</span></td><td>${qtd}</td></tr>`)
        .join("")}</tbody></table>`
}
<p class="vazio">Referência de mercado para agentes que executam ações: contenção entre 55% e 75%.
O Decreto 11.034/2022 fala em 60 segundos para o atendimento humano começar.</p>`,
  );
}

export function paginaAuditoria(
  registros: ReadonlyArray<{ tipo: string; detalhe: Record<string, unknown>; criadoEm: Date }>,
): string {
  const corpo =
    registros.length === 0
      ? '<p class="vazio">Nada registrado ainda.</p>'
      : `<table><thead><tr><th>Quando</th><th>Tipo</th><th>Detalhe</th></tr></thead><tbody>${registros
          .map(
            (r) =>
              `<tr><td>${r.criadoEm.toLocaleString("pt-BR")}</td><td><span class="chip">${escapar(r.tipo)}</span></td>
<td><code>${escapar(JSON.stringify(r.detalhe))}</code></td></tr>`,
          )
          .join("")}</tbody></table>`;

  return pagina("Auditoria", `<h1>Trilha de auditoria</h1>${corpo}`);
}

export function paginaSimulador(historico: readonly MensagemRegistro[]): string {
  const corpo = historico
    .map(
      (m) =>
        `<p class="msg ${m.direcao === "saida" ? "saida" : ""}">${escapar(m.texto)}</p>`,
    )
    .join("");

  return pagina(
    "Simulador",
    `<h1>Simulador de conversa</h1>
<p>Escreva como se fosse o cliente no WhatsApp. Serve para demonstrar o atendimento sem depender da Meta.</p>
<form method="post" action="/simulador">
  <div class="campo"><input name="texto" placeholder="oi, tem iPhone 14?" autofocus required></div>
  <button type="submit">Enviar</button>
</form>
<h2>Conversa</h2>${corpo || '<p class="vazio">Sem mensagens ainda.</p>'}`,
  );
}
