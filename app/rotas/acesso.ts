import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { podeGerir } from "../../lib/dominio/permissoes.js";
import { paginaLogin, paginaSemPermissao } from "../paginas.js";

export interface Usuario {
  readonly id: string;
  readonly papel: string;
}

export interface Acesso {
  readonly app: FastifyInstance;
  readonly autenticado: (requisicao: FastifyRequest) => Usuario | null;
  readonly html: (resposta: FastifyReply, corpo: string, status?: number) => FastifyReply;
}

/** Só deixa passar dono e gerente. Nos outros casos já responde. */
export function exigirGestao(acesso: Acesso, requisicao: FastifyRequest, resposta: FastifyReply): Usuario | null {
  const usuario = acesso.autenticado(requisicao);
  if (usuario === null) {
    void acesso.html(resposta, paginaLogin(), 401);
    return null;
  }
  if (!podeGerir(usuario.papel)) {
    void acesso.html(resposta, paginaSemPermissao(), 403);
    return null;
  }
  return usuario;
}
