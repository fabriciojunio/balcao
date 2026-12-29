// Horário de funcionamento no fuso da loja, e não no do servidor.

export interface HorarioLoja {
  readonly seg_sex: string | null;
  readonly sabado: string | null;
  readonly domingo: string | null;
}

const DIAS: Readonly<Record<string, keyof HorarioLoja>> = { Sat: "sabado", Sun: "domingo" };

export function lojaAberta(horario: HorarioLoja, fuso: string, agora: Date): boolean {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(agora);
  const parte = (tipo: string): string => partes.find((p) => p.type === tipo)?.value ?? "";

  const faixa = horario[DIAS[parte("weekday")] ?? "seg_sex"];
  if (faixa === null) return false;

  const [abre = "", fecha = ""] = faixa.split("-");
  const hora = `${parte("hour")}:${parte("minute")}`;
  return hora >= abre && hora < fecha;
}
