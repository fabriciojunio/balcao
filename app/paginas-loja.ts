// Telas de estoque e preços. Mesmo padrão de paginas.ts.

import { formatarBRL } from "../lib/dinheiro.js";
import type { ModeloTabelado, ProdutoEmEstoque } from "../lib/portas.js";
import type { PoliticaEmVigor } from "../lib/precos.js";
import { escapar, pagina } from "./paginas.js";

const semSimbolo = (centavos: number): string => formatarBRL(centavos).replace("R$ ", "");
const decimal = (valor: number): string => String(valor).replace(".", ",");

function campo(rotulo: string, nome: string, valor: string, dica = ""): string {
  return `<div class="campo"><label>${rotulo}<br><input name="${nome}" required value="${escapar(valor)}"></label>
${dica === "" ? "" : `<small>${dica}</small>`}</div>`;
}

export function paginaEstoque(
  produtos: readonly ProdutoEmEstoque[],
  conector: "painel" | "arquivo",
  aviso?: string,
): string {
  const origem =
    conector === "painel"
      ? "O que está aqui é o que o atendimento oferece."
      : "O estoque vem do arquivo exportado pelo sistema da loja. A próxima importação troca o que for alterado aqui.";

  const linhas = produtos
    .map((p, i) => {
      const formulario = `produto-${i}`;
      return `<tr><td>${escapar(p.descricao)}</td>
<td data-rotulo="Quantidade"><input form="${formulario}" name="quantidade" inputmode="numeric" required aria-label="Quantidade de ${escapar(p.descricao)}" value="${p.quantidade}"></td>
<td data-rotulo="Preço (R$)"><input form="${formulario}" name="preco" inputmode="decimal" required aria-label="Preço de ${escapar(p.descricao)}" value="${semSimbolo(p.precoTabela)}"></td>
<td><form id="${formulario}" method="post" action="/painel/estoque"><input type="hidden" name="id" value="${escapar(p.id)}">
<button type="submit">Salvar</button></form></td></tr>`;
    })
    .join("");

  return pagina(
    "Estoque",
    `<h1>Estoque</h1><p>${origem}</p>
${aviso === undefined ? "" : `<p role="alert" class="chip">${escapar(aviso)}</p>`}
${
  produtos.length === 0
    ? '<p class="vazio">Nenhum produto cadastrado.</p>'
    : `<table class="estoque"><thead><tr><th>Produto</th><th>Quantidade</th><th>Preço (R$)</th><th></th></tr></thead><tbody>${linhas}</tbody></table>`
}`,
  );
}

export function paginaPrecos(
  vigor: PoliticaEmVigor,
  troca: readonly ModeloTabelado[],
  avisos: readonly string[] = [],
): string {
  const p = vigor.conteudo;
  const parcelas = Object.entries(p.taxas_parcelamento)
    .map(([quantidade, taxa]) => `${quantidade}: ${decimal(taxa)}`)
    .join("; ");
  const origem = vigor.versao === 0 ? "arquivo de configuração da loja" : `versão ${vigor.versao}`;

  const tabela =
    troca.length === 0
      ? '<p class="vazio">Nenhum modelo. Sem tabela, toda troca vai para um vendedor.</p>'
      : `<table><thead><tr><th>Modelo</th><th>Valor base</th><th></th></tr></thead><tbody>${troca
          .map(
            (t) => `<tr><td>${escapar(t.modelo)}</td><td>${formatarBRL(t.valorBase)}</td>
<td><form method="post" action="/painel/troca/remover"><input type="hidden" name="modelo" value="${escapar(t.modelo)}">
<button type="submit" class="perigo">Tirar</button></form></td></tr>`,
          )
          .join("")}</tbody></table>`;

  return pagina(
    "Preços",
    `<h1>Preços</h1>
${avisos.length === 0 ? "" : `<div role="alert"><p>Nada foi publicado. Corrija:</p><ul>${avisos.map((a) => `<li>${escapar(a)}</li>`).join("")}</ul></div>`}
<p>Em vigor: <span class="chip">${origem}</span></p>
<form method="post" action="/painel/precos">
${campo("Margem mínima (%)", "margem", decimal(p.margem_minima_percentual), "Nenhuma oferta desce abaixo disso.")}
${campo("Desconto máximo em aparelho novo (%)", "teto_novo", decimal(p.teto_desconto_percentual.novo_lacrado))}
${campo("Desconto máximo em seminovo (%)", "teto_seminovo", decimal(p.teto_desconto_percentual.seminovo))}
${campo("Desconto máximo em acessório (%)", "teto_acessorio", decimal(p.teto_desconto_percentual.acessorio))}
${campo("Desconto por rodada (%)", "concessao", p.concessao_por_rodada.map(decimal).join("; "), "Separe com ponto e vírgula. Não pode diminuir.")}
${campo("Desconto que exige aprovação (R$)", "alcada", decimal(p.alcada_aprovacao_humana_reais))}
${campo("Acréscimo por parcela (%)", "parcelas", parcelas, "Parcelas: acréscimo. Exemplo: 1: 0; 2: 2,4; 3: 3,6")}
<button type="submit">Publicar nova versão</button>
</form>
<h2>Tabela de troca</h2>${tabela}
<h2>Incluir ou alterar modelo</h2>
<form method="post" action="/painel/troca">
${campo("Modelo", "modelo", "")}
${campo("Valor base (R$)", "valor", "")}
<button type="submit">Salvar modelo</button>
</form>`,
  );
}
