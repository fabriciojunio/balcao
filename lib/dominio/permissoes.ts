// Quem pode o quê no painel. Preço, aprovação e dado pessoal são de quem
// responde pela loja; atender é de todos.

const GESTAO: ReadonlySet<string> = new Set(["dono", "gerente"]);

/** Aprovar proposta acima da alçada, mudar preço, mexer em dado pessoal. */
export function podeGerir(papel: string): boolean {
  return GESTAO.has(papel);
}
