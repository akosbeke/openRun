import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'test-results', 'playwright-report', 'ios'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
);
