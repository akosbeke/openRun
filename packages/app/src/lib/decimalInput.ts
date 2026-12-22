// Digits with at most one decimal comma or point, as many keyboards give only one of them, also without
// the zero before it: ",5". Undefined for anything else
export function parseDecimal(input: string): number | undefined {
  const trimmed = input.trim();
  return /^(\d+([.,]\d+)?|[.,]\d+)$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : undefined;
}
