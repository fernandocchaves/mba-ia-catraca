// Datas: o produto usa America/Sao_Paulo com offset fixo −03:00 (sem horário de verão)
// para entrada (datetime-local), exibição e API.
const OFFSET_MINUTES = -180;
const OFFSET_ISO = '-03:00';

function shifted(date: Date): Date {
  return new Date(date.getTime() + OFFSET_MINUTES * 60_000);
}
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Interpreta o valor de um `<input type="datetime-local">` como horário de São Paulo.
 * `parseLocalDateTime('2027-01-10T21:00')` → Date de 2027-01-11T00:00Z. Inválido → `null`.
 */
export function parseLocalDateTime(input: string | null | undefined): Date | null {
  if (input == null) return null;
  const m = String(input).trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00'] = m;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${OFFSET_ISO}`);
  if (Number.isNaN(date.getTime())) return null;
  // Rejeita datas que o JS "corrige" (ex.: 31/02): os componentes precisam bater.
  const local = shifted(date);
  if (
    local.getUTCFullYear() !== Number(y) ||
    local.getUTCMonth() + 1 !== Number(mo) ||
    local.getUTCDate() !== Number(d) ||
    local.getUTCHours() !== Number(h) ||
    local.getUTCMinutes() !== Number(mi)
  ) {
    return null;
  }
  return date;
}

/** Exibição: `dd/mm/aaaa HH:mm` no horário de São Paulo. */
export function formatDateTime(date: Date): string {
  const l = shifted(date);
  return `${pad(l.getUTCDate())}/${pad(l.getUTCMonth() + 1)}/${l.getUTCFullYear()} ${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}`;
}

/** API: ISO 8601 com offset, ex.: `2026-12-05T21:00:00-03:00`. */
export function toIsoWithOffset(date: Date): string {
  const l = shifted(date);
  return (
    `${l.getUTCFullYear()}-${pad(l.getUTCMonth() + 1)}-${pad(l.getUTCDate())}` +
    `T${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}:${pad(l.getUTCSeconds())}${OFFSET_ISO}`
  );
}

/** Valor para preencher um `<input type="datetime-local">`: `2026-12-05T21:00`. */
export function toDateTimeLocalValue(date: Date): string {
  return toIsoWithOffset(date).slice(0, 16);
}
