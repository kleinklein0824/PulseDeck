import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = [
  { ignores: ['.next/**', 'node_modules/**', 'data/**', 'desktop-stage/**', 'release/**', 'electron/**', 'scripts/**'] },
  ...nextVitals,
  ...nextTs,
];

export default eslintConfig;
