// Canal oficial da Meta. Toda requisição recebida tem a assinatura conferida
// antes de virar conversa.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { Canal, EnvioCanal } from "../portas.js";
import { erro, ok, type Result } from "../result.js";

export interface OpcoesWhatsApp {
  readonly apiUrl: string;
  readonly phoneNumberId: string;
  readonly token: string;
  readonly timeoutMs: number;
}

/**
 * Falhas em que o pedido nem chegou à Meta, e por isso dá para repetir. Com
 * tempo estourado ou conexão cortada no meio, a mensagem pode já ter saído.
 */
const SEM_CONEXAO: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

export function canalWhatsApp(opcoes: OpcoesWhatsApp): Canal {
  const autorizacao = { authorization: `Bearer ${opcoes.token}` };
  const buscar = (url: string, init: RequestInit = {}): Promise<Response> =>
    fetch(url, { ...init, signal: AbortSignal.timeout(opcoes.timeoutMs) });

  const mandar = async (telefone: string, conteudo: Record<string, unknown>): Promise<Result<EnvioCanal>> => {
    try {
      const resposta = await buscar(`${opcoes.apiUrl}/${opcoes.phoneNumberId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", ...autorizacao },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: telefone,
          ...conteudo,
        }),
      });

      if (!resposta.ok) {
        return erro("INTERNO", `Meta devolveu HTTP ${resposta.status}`, {
          corpo: (await resposta.text()).slice(0, 400),
          transitoria: resposta.status === 429 || resposta.status >= 500,
        });
      }

      const corpo = (await resposta.json()) as { messages?: Array<{ id?: string }> };
      return ok({ idExterno: corpo.messages?.[0]?.id ?? "" });
    } catch (e) {
      const falha = e as Error;
      return erro("INTERNO", `Falha ao enviar pelo WhatsApp: ${falha.message}`, {
        transitoria: SEM_CONEXAO.has((falha.cause as { code?: string } | undefined)?.code ?? ""),
      });
    }
  };

  return {
    nome: "meta_cloud_api",

    enviar: (telefone, texto) => mandar(telefone, { type: "text", text: { preview_url: false, body: texto } }),

    enviarImagem(telefone, urlOuId, legenda) {
      const origem = /^https?:\/\//.test(urlOuId) ? { link: urlOuId } : { id: urlOuId };
      return mandar(telefone, { type: "image", image: { ...origem, caption: legenda } });
    },

    enviarModelo: (telefone, modelo) =>
      mandar(telefone, {
        type: "template",
        template: {
          name: modelo.nome,
          language: { code: modelo.idioma },
          components:
            modelo.parametros.length === 0
              ? []
              : [{ type: "body", parameters: modelo.parametros.map((text) => ({ type: "text", text })) }],
        },
      }),

    async baixarMidia(midiaId) {
      try {
        const meta = await buscar(`${opcoes.apiUrl}/${encodeURIComponent(midiaId)}`, { headers: autorizacao });
        if (!meta.ok) return erro("NAO_ENCONTRADO", `Mídia ${midiaId} não encontrada.`);

        const { url, mime_type } = (await meta.json()) as { url?: string; mime_type?: string };
        if (url === undefined) return erro("NAO_ENCONTRADO", "Mídia sem URL de download.");

        const arquivo = await buscar(url, { headers: autorizacao });
        if (!arquivo.ok) return erro("INTERNO", `Download da mídia devolveu ${arquivo.status}.`);

        return ok({
          conteudo: Buffer.from(await arquivo.arrayBuffer()),
          mime: mime_type ?? "application/octet-stream",
        });
      } catch (e) {
        return erro("INTERNO", `Falha ao baixar mídia: ${(e as Error).message}`);
      }
    },
  };
}

/** Confere o X-Hub-Signature-256 sem vazar tempo na comparação. */
export function assinaturaValida(corpoBruto: string, cabecalho: string | undefined, appSecret: string): boolean {
  if (cabecalho === undefined || !cabecalho.startsWith("sha256=")) return false;

  const esperado = createHmac("sha256", appSecret).update(corpoBruto, "utf8").digest("hex");
  const recebido = cabecalho.slice("sha256=".length);
  if (recebido.length !== esperado.length) return false;

  return timingSafeEqual(Buffer.from(recebido, "hex"), Buffer.from(esperado, "hex"));
}

export type TipoMensagem = "texto" | "audio" | "imagem" | "outro";

export interface MensagemDoWebhook {
  readonly telefone: string;
  readonly texto: string;
  readonly idExterno: string;
  readonly tipo: TipoMensagem;
  readonly midiaId?: string;
  readonly nome?: string;
}

interface MensagemBruta {
  from?: string;
  id?: string;
  type?: string;
  text?: { body?: string };
  audio?: { id?: string };
  voice?: { id?: string };
  image?: { id?: string; caption?: string };
}

interface PayloadWebhook {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: MensagemBruta[];
      };
    }>;
  }>;
}

/**
 * Extrai as mensagens do cliente. Áudio e imagem entram como tal, porque no
 * Brasil metade das mensagens para empresa é áudio: descartar seria descartar
 * metade dos clientes. Status de entrega continua ignorado.
 */
export function mensagensDoWebhook(payload: unknown): MensagemDoWebhook[] {
  const p = payload as PayloadWebhook;
  const encontradas: MensagemDoWebhook[] = [];

  for (const entrada of p.entry ?? []) {
    for (const mudanca of entrada.changes ?? []) {
      const valor = mudanca.value;
      const nome = valor?.contacts?.[0]?.profile?.name;

      for (const bruta of valor?.messages ?? []) {
        const convertida = converter(bruta, nome);
        if (convertida !== null) encontradas.push(convertida);
      }
    }
  }

  return encontradas;
}

function converter(bruta: MensagemBruta, nome: string | undefined): MensagemDoWebhook | null {
  const { from: telefone, id: idExterno } = bruta;
  if (telefone === undefined || idExterno === undefined) return null;

  const base = { telefone, idExterno, ...(nome === undefined ? {} : { nome }) };
  const midia = bruta.audio?.id ?? bruta.voice?.id ?? bruta.image?.id;

  switch (bruta.type) {
    case "text": {
      const texto = bruta.text?.body;
      return texto === undefined ? null : { ...base, tipo: "texto", texto };
    }
    case "audio":
    case "voice":
      return midia === undefined ? null : { ...base, tipo: "audio", texto: "", midiaId: midia };
    case "image":
      return midia === undefined
        ? null
        : { ...base, tipo: "imagem", texto: bruta.image?.caption ?? "", midiaId: midia };
    case undefined:
      return null;
    default:
      return { ...base, tipo: "outro", texto: "" };
  }
}
