module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      ['engine', 'contracts', 'ai', 'sdk', 'tokens', 'config', 'api', 'web', 'mobile', 'infra', 'docs', 'deps'],
    ],
  },
};
