const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('node:path');

/**
 * Metro configuration for a pnpm monorepo.
 *
 * Two settings are load-bearing. `watchFolders` lets Metro see the workspace
 * packages outside this app, and `disableHierarchicalLookup` plus the explicit
 * `nodeModulesPaths` stop Metro from resolving two copies of React through
 * pnpm's symlinked store — the cause of the "invalid hook call" that otherwise
 * appears the moment a workspace package is imported.
 */
const workspaceRoot = path.resolve(__dirname, '../..');
const projectRoot = __dirname;

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.disableHierarchicalLookup = true;

module.exports = withNativeWind(config, { input: './global.css' });
