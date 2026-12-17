const ROLES: Record<string, string> = {
  table: 'table',
  thead: 'rowgroup',
  tbody: 'rowgroup',
  tr: 'row',
  td: 'cell',
  'th[scope="col"]': 'columnheader',
  'th[scope="row"]': 'rowheader',
};

// Safari drops the roles of a table that the styles lay out in another way, unless they are written
// out. The tests here see them either way, so this reads the attribute
export function expectTableRoles(table: HTMLElement) {
  const parts = [table, ...table.querySelectorAll('thead, tbody, tr, th, td')];
  const wrong = parts.filter((part) => {
    const kind = Object.keys(ROLES).find((selector) => part.matches(selector));
    return kind === undefined || part.getAttribute('role') !== ROLES[kind];
  });
  expect(wrong.map((part) => part.outerHTML)).toEqual([]);
}
