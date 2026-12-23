import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// The attributes and props that show their text
const TEXT_PROPS = [
  'action',
  'alt',
  'aria-description',
  'aria-label',
  'aria-roledescription',
  'aria-valuetext',
  'busy',
  'cancelFailed',
  'decreaseLabel',
  'detail',
  'end',
  'error',
  'exportNote',
  'eyebrow',
  'heading',
  'hint',
  'increaseLabel',
  'kicker',
  'label',
  'none',
  'note',
  'placeholder',
  'sub',
  'tag',
  'text',
  'title',
  'value',
  'why',
];

// The properties that show their text, in an object inside JSX. Not value: an option's is a code
const TEXT_KEYS = ['detail', 'label', 'none', 'sub', 'text', 'title'];

// Text written out right there, picked by a condition or joined with +, up to three deep. Not below
// a call or a comparison, where a string is a code
const PICKED =
  '> :matches(ConditionalExpression, LogicalExpression, BinaryExpression[operator="+"]) ';
const literalsIn = (parent) =>
  [0, 1, 2, 3].flatMap((depth) =>
    ['Literal[value=/\\p{L}/u]', 'TemplateLiteral > TemplateElement[value.raw=/\\p{L}/u]'].map(
      (literal) => `${parent} ${PICKED.repeat(depth)}> ${literal}`,
    ),
  );

const TEXT_PROP = `JSXAttribute[name.name=/^(${TEXT_PROPS.join('|')})$/]`;
const LITERAL_TEXT = [
  'JSXText[value=/\\p{L}/u]',
  ...literalsIn(':matches(JSXElement, JSXFragment) > JSXExpressionContainer'),
  `${TEXT_PROP} > Literal[value=/\\p{L}/u]`,
  ...literalsIn(`${TEXT_PROP} > JSXExpressionContainer`),
  ...literalsIn(
    `:matches(JSXElement, JSXFragment) Property[key.name=/^(${TEXT_KEYS.join('|')})$/]`,
  ),
];

export default tseslint.config(
  { ignores: ['dist', 'dist-demo', 'dist-server', 'test-results', 'playwright-report', 'ios'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['src/**/*.tsx'],
    // Picker is the developer view
    ignores: ['src/**/*.test.tsx', 'src/test/**', 'src/screens/Picker.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...LITERAL_TEXT.map((selector) => ({
          selector,
          message: 'Put text in packages/text and read it with useText().',
        })),
      ],
    },
  },
);
