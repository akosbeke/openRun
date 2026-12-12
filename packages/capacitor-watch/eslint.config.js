import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.build', '.swiftpm'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
);
