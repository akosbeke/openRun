// A sentence with marked parts, such as a link or a bold word, in the order they are read:
// ['No start date fits this race. ', { mark: 'link', text: 'Change the race date' }]. Every space is
// in the strings. An entry names its marks, Rich<'link'>, so that a screen has to draw each of them
export type Rich<Mark extends string> = readonly (
  string | { readonly mark: Mark; readonly text: string }
)[];
