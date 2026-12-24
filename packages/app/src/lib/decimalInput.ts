// Digits with at most one decimal comma or point, as many keyboards give only one of them, also without
// the zero before it: ",5". Undefined for anything else
export function parseDecimal(input: string): number | undefined {
  const trimmed = input.trim();
  return /^(\d+([.,]\d+)?|[.,]\d+)$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : undefined;
}

// A whole number, also with the thousands separator of any region: "2,500", "2.500", "2 500", "2’500".
// Undefined for anything else
export function parseWhole(input: string): number | undefined {
  const trimmed = input.trim();
  return /^(\d+|\d{1,3}([.,\s'’])\d{3}(\2\d{3})*)$/.test(trimmed)
    ? Number(trimmed.replace(/\D/g, ''))
    : undefined;
}
