// Dinheiro: sempre centavos inteiros internamente; reais só na entrada e na exibição.

/**
 * Converte reais digitados em centavos. Aceita `150`, `150,00`, `150.00`, `1.500,00`, `1500,5`
 * (com ou sem `R$`). Retorna `null` se o formato for inválido. Não valida o sinal além de
 * rejeitar `-`: quem chama decide se 0 é aceitável (preço exige > 0).
 */
export function parseReais(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/^R\$\s*/i, '');
  let intPart: string;
  let fracPart = '';
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/))) {
    intPart = m[1]!.replace(/\./g, '');
    fracPart = m[2] ?? '';
  } else if ((m = s.match(/^(\d+)(?:,(\d{1,2}))?$/))) {
    intPart = m[1]!;
    fracPart = m[2] ?? '';
  } else if ((m = s.match(/^(\d+)\.(\d{1,2})$/))) {
    intPart = m[1]!;
    fracPart = m[2]!;
  } else {
    return null;
  }
  const cents = Number(intPart) * 100 + Number(fracPart.padEnd(2, '0') || '0');
  return Number.isSafeInteger(cents) ? cents : null;
}

/** `formatCents(150000)` → `R$ 1.500,00` (espaço comum, não NBSP). */
export function formatCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = (abs % 100).toString().padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${reais},${centavos}`;
}

/** Valor para preencher um campo de formulário em reais: `15000` → `150,00`. */
export function centsToReaisInput(cents: number): string {
  return formatCents(cents).replace(/^R\$ /, '');
}
