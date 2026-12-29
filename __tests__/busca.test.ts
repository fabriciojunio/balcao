import { describe, expect, it } from "vitest";
import { ordenarPorPedido } from "../lib/dominio/busca.js";

const ESTOQUE = [
  { descricao: "iPhone 13 128 GB azul seminovo", precoTabela: 2400 },
  { descricao: "iPhone 14 128 GB preto", precoTabela: 3200 },
  { descricao: "iPhone 15 128 GB azul", precoTabela: 4100 },
  { descricao: "iPhone 15 256 GB preto", precoTabela: 4900 },
  { descricao: "Galaxy S23 256 GB verde", precoTabela: 3600 },
];
const buscar = (termo: string) => ordenarPorPedido(ESTOQUE, termo).map((p) => p.descricao);

describe("busca pelo que o cliente pediu", () => {
  it.each([
    ["tem iPhone 15?", ["iPhone 15 128 GB azul", "iPhone 15 256 GB preto"]],
    ["iphone15 256gb", ["iPhone 15 256 GB preto"]],
    ["o s23 ta quanto", ["Galaxy S23 256 GB verde"]],
  ])("%s traz só o modelo pedido", (termo, esperado) => {
    expect(buscar(termo)).toEqual(esperado);
  });

  it("sem o modelo no estoque, traz os parecidos na frente", () => {
    expect(buscar("iPhone 16")[0]).toBe("iPhone 13 128 GB azul seminovo");
    expect(buscar("iPhone 16").at(-1)).toBe("Galaxy S23 256 GB verde");
  });

  it("sem modelo no pedido, vai do mais barato ao mais caro", () => {
    expect(buscar("iPhone")[0]).toBe("iPhone 13 128 GB azul seminovo");
  });
});
