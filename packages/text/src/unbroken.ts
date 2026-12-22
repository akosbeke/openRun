// A name can hold a measure: "200 m reps", or a race the runner named. Keeps each number on one line
// with its unit, and sets with their reps. units: the language's own, as a pattern
export function unbrokenWith(units: string): (name: string) => string {
  const beforeUnit = new RegExp(`(\\d) (?=(?:${units})|×)`, 'gu');
  return (name) => name.replace(beforeUnit, '$1\u00a0').replace(/× (?=\d)/g, '×\u00a0');
}
