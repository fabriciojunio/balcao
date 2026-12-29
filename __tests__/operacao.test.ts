import { afterEach, describe, expect, it, vi } from "vitest";
import { criarAdaptadoresMemoria } from "../lib/adaptadores/memoria.js";
import { canalComRepeticao } from "../lib/adaptadores/repeticao.js";
import { canalWhatsApp } from "../lib/adaptadores/whatsapp.js";
import { criarAgrupador, juntar } from "../lib/agrupador.js";
import { reais } from "../lib/dinheiro.js";
import { lojaAberta } from "../lib/dominio/horario.js";
import { podeRetomar, type SituacaoRetomada } from "../lib/dominio/retomada.js";
import { lerEstoqueCsv } from "../lib/estoque-csv.js";
import { loggerSilencioso as log } from "../lib/log.js";
import { clienteSimulador } from "../lib/modelo/simulador.js";
import { montarOrquestrador } from "../lib/montagem.js";
import { auditoriaMedida, criarMedidor, modeloMedido } from "../lib/observabilidade.js";
import { atender, type MensagemRecebida } from "../lib/orquestrador.js";
import { escalonamentosComAviso } from "../lib/plantao.js";
import type { Canal, Relogio } from "../lib/portas.js";
import { criarGestaoPrecos } from "../lib/precos.js";
import { erro, ok } from "../lib/result.js";
import { retomarConversas } from "../lib/retomada.js";
import { agendar } from "../lib/rotinas.js";
import { validarConfig } from "../lib/tenant/carregar.js";
import { config } from "./fixtures.js";

const SEGUNDA_11H = new Date("2026-08-03T14:00:00.000Z");
const SEGUNDA_22H = new Date("2026-08-04T01:00:00.000Z");
const TELEFONE = "5514999990000";
const em = (data: Date): Relogio => ({ agora: () => data });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("agrupamento da mensagem quebrada", () => {
  const texto = (t: string, idExterno: string): MensagemRecebida => ({ telefone: TELEFONE, texto: t, idExterno });

  it("junta o que chega dentro da janela e atende uma vez", async () => {
    vi.useFakeTimers();
    const atendidas: MensagemRecebida[] = [];
    const g = criarAgrupador({ janelaMs: 8000, log, atender: async (m) => void atendidas.push(m) });
    g.receber(texto("oi", "1"));
    await vi.advanceTimersByTimeAsync(5000);
    g.receber(texto("tem iPhone 14?", "2"));
    g.receber(texto("tem iPhone 14?", "2"));
    await vi.advanceTimersByTimeAsync(7999);
    expect(atendidas).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(atendidas).toHaveLength(1);
    expect(atendidas[0]).toMatchObject({ texto: "oi\ntem iPhone 14?", partes: [{ idExterno: "1" }, { idExterno: "2" }] });
  });

  it("não espera para sempre quem não para de digitar", async () => {
    vi.useFakeTimers();
    const atender = vi.fn(async () => undefined);
    const g = criarAgrupador({ janelaMs: 1000, log, atender });
    for (let i = 0; i < 5; i++) {
      g.receber(texto(`parte ${i}`, String(i)));
      await vi.advanceTimersByTimeAsync(700);
    }
    expect(atender).toHaveBeenCalled();
  });

  it("áudio e foto não se misturam com texto", () => {
    const audio: MensagemRecebida = { telefone: TELEFONE, texto: "", tipo: "audio", idExterno: "a" };
    expect(juntar([texto("a", "1"), texto("b", "2"), audio, texto("c", "3")]).map((m) => m.texto)).toEqual(["a\nb", "", "c"]);
  });

  it("atende o mesmo telefone em fila, e falha não trava a próxima", async () => {
    let simultaneas = 0;
    let pico = 0;
    const vistas: string[] = [];
    const g = criarAgrupador({
      janelaMs: 0,
      log,
      atender: async (m) => {
        pico = Math.max(pico, ++simultaneas);
        await Promise.resolve();
        simultaneas -= 1;
        vistas.push(m.texto);
        if (m.texto === "a") throw new Error("falhou");
      },
    });
    ["a", "b", "c"].forEach((t) => g.receber(texto(t, t)));
    await g.descarregar();
    expect(vistas).toEqual(["a", "b", "c"]);
    expect(pico).toBe(1);
  });
});

function montar(opcoes: { agora?: Date; canal?: Canal } = {}) {
  const relogio = em(opcoes.agora ?? SEGUNDA_11H);
  const m = criarAdaptadoresMemoria({
    relogio,
    produtos: [
      { id: "p", descricao: "iPhone 14 128 GB preto", categoria: "novo_lacrado", precoTabela: reais(3200), custo: reais(2700), quantidade: 2, sincronizadoEm: relogio.agora() },
    ],
  });
  const deps = montarOrquestrador({
    config,
    repositorios: m,
    modelo: clienteSimulador(),
    canal: opcoes.canal ?? m.canal,
    relogio,
    log,
    agenteAtivo: () => true,
  });
  return { m, deps, relogio };
}

describe("atendimento", () => {
  it("lê os pedaços como uma pergunta só e guarda cada um como chegou", async () => {
    const { m, deps } = montar();
    const partes = [{ texto: "tem", idExterno: "1" }, { texto: "iPhone 14?", idExterno: "2" }];
    const r = await atender({ telefone: TELEFONE, texto: "tem\niPhone 14?", partes }, deps);
    expect(r.ok && r.value.respostas.join(" ")).toContain("R$ 3.200,00");
    expect(m.estado.mensagens.filter((x) => x.direcao === "entrada").map((x) => x.texto)).toEqual(["tem", "iPhone 14?"]);

    const repetida = await atender({ telefone: TELEFONE, texto: "tem\niPhone 14?", partes }, deps);
    expect(repetida.ok && repetida.value.ignorada).toBe("duplicada");
  });

  it("com a loja fechada, não promete vendedor na hora", async () => {
    const { deps } = montar({ agora: SEGUNDA_22H });
    const r = await atender({ telefone: TELEFONE, texto: "quero falar com um vendedor" }, deps);
    expect(r.ok && r.value.respostas).toContain(config.textos.fora_do_horario);
  });

  it("registra na trilha a mensagem que o cliente não recebeu", async () => {
    const { m, deps } = montar({ canal: { nome: "fora", enviar: async () => erro("INTERNO", "fora do ar") } });
    await atender({ telefone: TELEFONE, texto: "tem iPhone 14?" }, deps);
    expect((await m.metricas.resumo(new Date(0))).falhasDeEnvio).toBeGreaterThan(0);
  });
});

describe("horário da loja", () => {
  it.each([
    ["segunda às 11h", SEGUNDA_11H, true],
    ["segunda às 22h", SEGUNDA_22H, false],
    ["sábado às 12h59", new Date("2026-08-08T15:59:00Z"), true],
    ["sábado às 13h", new Date("2026-08-08T16:00:00Z"), false],
    ["domingo", new Date("2026-08-09T14:00:00Z"), false],
  ])("%s", (_quando, data, aberta) => {
    expect(lojaAberta(config.tenant.horario, "America/Sao_Paulo", data)).toBe(aberta);
  });
});

describe("repetição do envio", () => {
  const passageira = erro("INTERNO", "429", { transitoria: true });
  const canalCom = (respostas: Array<ReturnType<typeof erro> | ReturnType<typeof ok<{ idExterno: string }>>>) => {
    const enviar = vi.fn(async () => respostas.shift()!);
    const esperas: number[] = [];
    const canal = canalComRepeticao({ nome: "x", enviar }, { log, esperar: async (ms) => void esperas.push(ms) });
    return { canal, enviar, esperas };
  };

  it("repete falha passageira esperando cada vez mais", async () => {
    const { canal, esperas } = canalCom([passageira, passageira, ok({ idExterno: "1" })]);
    expect((await canal.enviar("1", "oi")).ok).toBe(true);
    expect(esperas).toEqual([500, 1000]);
  });

  it("desiste na terceira e não repete recusa definitiva", async () => {
    const insistente = canalCom([passageira, passageira, passageira]);
    expect((await insistente.canal.enviar("1", "oi")).ok).toBe(false);
    expect(insistente.enviar).toHaveBeenCalledTimes(3);

    const recusada = canalCom([erro("INTERNO", "400", { transitoria: false })]);
    await recusada.canal.enviar("1", "oi");
    expect(recusada.enviar).toHaveBeenCalledTimes(1);
  });
});

describe("falhas da Meta", () => {
  const canal = canalWhatsApp({ apiUrl: "https://meta.exemplo", phoneNumberId: "1", token: "t", timeoutMs: 50 });
  const falhaDeRede = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
  const transitoria = async () => {
    const r = await canal.enviar("1", "oi");
    return r.ok ? null : r.error.detalhes?.transitoria;
  };

  it.each([
    [429, true],
    [503, true],
    [400, false],
  ])("HTTP %i é passageira: %s", async (status, esperado) => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status }));
    expect(await transitoria()).toBe(esperado);
  });

  it.each([
    ["ECONNREFUSED", true],
    ["ECONNRESET", false],
  ])("rede %s é passageira: %s", async (code, esperado) => {
    vi.stubGlobal("fetch", async () => Promise.reject(falhaDeRede(code)));
    expect(await transitoria()).toBe(esperado);
  });

  it("não repete quando o tempo estoura: a mensagem pode ter saído", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      new Promise((_ok, falhar) => init.signal?.addEventListener("abort", () => falhar(init.signal?.reason))),
    );
    expect(await transitoria()).toBe(false);
  });

  it("manda modelo aprovado com os parâmetros", async () => {
    const fetchFalso = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ messages: [{ id: "w1" }] }));
    vi.stubGlobal("fetch", fetchFalso);
    const r = await canal.enviarModelo!("1", { nome: "retomada", idioma: "pt_BR", parametros: ["Ana"] });
    expect(r).toEqual(ok({ idExterno: "w1" }));
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body))).toMatchObject({
      type: "template",
      template: { name: "retomada", components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }] },
    });
  });
});

describe("retomada", () => {
  const regra = { ativa: true, aposHoras: 24, intervaloHoras: 72, maximo: 2 };
  const base: SituacaoRetomada = {
    estado: "negociacao",
    aceitaContato: true,
    retomadas: 0,
    retomadaEm: null,
    ultimaMensagemEm: new Date("2026-08-01T14:00:00Z"),
  };

  it.each<[string, Partial<SituacaoRetomada>, boolean]>([
    ["consentiu e parou", {}, true],
    ["sem consentimento", { aceitaContato: false }, false],
    ["já teve duas", { retomadas: 2 }, false],
    ["com vendedor", { estado: "atendimento_humano" }, false],
    ["falou há pouco", { ultimaMensagemEm: SEGUNDA_11H }, false],
    ["retomada recente", { retomadas: 1, retomadaEm: new Date("2026-08-02T14:00:00Z") }, false],
  ])("%s", (_caso, troca, esperado) => {
    expect(podeRetomar({ ...base, ...troca }, regra, SEGUNDA_11H)).toBe(esperado);
  });

  it("envia a quem consentiu, conta uma vez e devolve ao atendimento quando responde", async () => {
    const { m, deps } = montar({ agora: new Date("2026-08-01T13:00:00Z") });
    const c = await m.conversas.abrirOuRecuperar(TELEFONE, "Ana");
    await m.conversas.atualizar(c.id, { estado: "negociacao" });
    await m.leads.registrar({ conversaId: c.id, interesse: "iPhone", aceitaContato: true });

    const ligada = { ...config, retomada: { ...config.retomada, ativa: true, modelo: "volta" } };
    const pedir = (agora: Date, simular = false) =>
      retomarConversas({ ...m, config: ligada, relogio: em(agora), log }, { simular });

    expect(await pedir(SEGUNDA_22H)).toMatchObject({ candidatas: 0 });
    expect(await pedir(SEGUNDA_11H, true)).toEqual({ candidatas: 1, enviadas: 0, falhas: 0 });
    expect(await pedir(SEGUNDA_11H)).toEqual({ candidatas: 1, enviadas: 1, falhas: 0 });
    expect(m.estado.enviados.at(-1)?.texto).toBe("[volta] Ana");
    expect((await m.conversas.porId(c.id))?.estado).toBe("retomada");

    const r = await atender({ telefone: TELEFONE, texto: "tem iPhone 14?" }, deps);
    expect(r.ok && r.value.estado).not.toBe("retomada");
  });

  it("não liga sem o nome do modelo aprovado", () => {
    expect(validarConfig({ ...config, retomada: { ativa: true } }).ok).toBe(false);
  });
});

describe("aviso ao plantão", () => {
  it("avisa sem dado do cliente e respeita o intervalo", async () => {
    let agora = SEGUNDA_11H;
    const relogio: Relogio = { agora: () => agora };
    const m = criarAdaptadoresMemoria({ relogio });
    const comPlantao = { ...config, plantao: { ...config.plantao, telefone: "5514988887777" } };
    const e = escalonamentosComAviso(m.escalonamentos, { config: comPlantao, canal: m.canal, relogio, log });

    await e.criar("c1", "frustracao", "cliente Ana, 5514999990000");
    await e.criar("c2", "frustracao", "outro");
    expect(m.estado.enviados).toHaveLength(1);
    expect(m.estado.enviados[0]?.texto).not.toMatch(/Ana|99999/);

    agora = new Date(SEGUNDA_11H.getTime() + 5 * 60_000);
    await e.criar("c3", "frustracao", "x");
    expect(m.estado.enviados).toHaveLength(2);
    expect(await e.listarAbertos(5)).toHaveLength(3);
  });

  it("aviso que falha não impede o escalonamento, e sem telefone nada muda", async () => {
    const m = criarAdaptadoresMemoria({ relogio: em(SEGUNDA_11H) });
    const canal: Canal = { nome: "x", enviar: async () => Promise.reject(new Error("fora")) };
    const comPlantao = { ...config, plantao: { ...config.plantao, telefone: "5514988887777" } };
    const opcoes = { canal, relogio: em(SEGUNDA_11H), log };
    const e = escalonamentosComAviso(m.escalonamentos, { ...opcoes, config: comPlantao });
    expect((await e.criar("c", "frustracao", "x")).id).not.toBe("");
    expect(escalonamentosComAviso(m.escalonamentos, { ...opcoes, config })).toBe(m.escalonamentos);
  });
});

describe("estoque por arquivo", () => {
  const CABECALHO = "SKU;Descrição;Categoria;Preço;Custo;Quantidade;Memória GB;Cor;Etiquetas\n";

  it("lê aspas, acento no cabeçalho e dinheiro em português", () => {
    const r = lerEstoqueCsv(`\uFEFF${CABECALHO}A1;"iPhone 14; ""preto""";Novo lacrado;3.200,00;2700;3;128;preto;vitrine|lancamento\r\n`);
    expect(r).toEqual(
      ok([
        { sku: "A1", descricao: 'iPhone 14; "preto"', categoria: "novo_lacrado", precoTabela: 320000, custo: 270000, quantidade: 3, memoriaGb: 128, cor: "preto", etiquetas: ["vitrine", "lancamento"] },
      ]),
    );
  });

  it("recusa o arquivo inteiro e aponta todas as linhas ruins", () => {
    const r = lerEstoqueCsv(`${CABECALHO}A1;Capa;acessorio;80;30;5;;;\nA1;Capa;brinde;0;x;-1;abc;;\n;;acessorio;80;30;;;;\n`);
    expect(r.ok).toBe(false);
    const problemas = r.ok ? [] : (r.error.detalhes?.problemas as string[]);
    expect(problemas).toHaveLength(9);
    expect(problemas[0]).toBe("linha 3: sku A1 repetido");
  });

  it.each(["", CABECALHO, "sku,preco\nA,1\n"])("recusa arquivo vazio ou sem coluna: %j", (conteudo) => {
    expect(lerEstoqueCsv(conteudo).ok).toBe(false);
  });
});

describe("política em vigor", () => {
  it("não sobe com política inválida gravada no banco", async () => {
    const politicas = { vigente: async () => ({ id: "1", versao: 3, conteudo: {} }), publicar: vi.fn() };
    await expect(criarGestaoPrecos(config, politicas)).rejects.toThrow("versão 3");
  });
});

describe("medição", () => {
  it("conta eventos e duração no formato do Prometheus", async () => {
    const medidor = criarMedidor();
    const m = criarAdaptadoresMemoria({ relogio: em(SEGUNDA_11H) });
    const auditoria = auditoriaMedida(m.auditoria, medidor);
    await auditoria.registrar("escalonamento", { motivo: 'com "aspas"' });
    expect(await auditoria.listar(5)).toHaveLength(1);

    const falho = { nome: "x", versao: "1", gerar: async () => erro("INTERNO", "fora") };
    await modeloMedido(falho, medidor).gerar({ mensagens: [], temperatura: 0, tetoTokens: 1 });

    const texto = medidor.texto();
    expect(texto).toContain('balcao_eventos_total{tipo="escalonamento",motivo="com \\"aspas\\""} 1');
    expect(texto).toContain('balcao_modelo_duracao_segundos_bucket{resultado="falha",le="+Inf"} 1');
    expect(texto).toContain('balcao_modelo_duracao_segundos_count{resultado="falha"} 1');
  });
});

describe("rotina interna", () => {
  it("não sobrepõe execuções, sobrevive a falha e para", async () => {
    vi.useFakeTimers();
    let soltar: () => void = () => undefined;
    const tarefa = vi
      .fn<() => Promise<unknown>>()
      .mockImplementationOnce(() => new Promise<void>((pronto) => (soltar = pronto)))
      .mockRejectedValueOnce(new Error("banco fora"))
      .mockResolvedValue({});
    const parar = agendar("teste", 1000, tarefa, log);

    await vi.advanceTimersByTimeAsync(3000);
    expect(tarefa).toHaveBeenCalledTimes(1);
    soltar();
    await vi.advanceTimersByTimeAsync(2000);
    expect(tarefa).toHaveBeenCalledTimes(3);
    parar();
    await vi.advanceTimersByTimeAsync(5000);
    expect(tarefa).toHaveBeenCalledTimes(3);
  });
});
