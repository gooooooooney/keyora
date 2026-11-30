const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const sharedSrcRoot = path.resolve(workspaceRoot, "src");
const mobileSrcRoot = path.resolve(projectRoot, "src");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  "@": mobileSrcRoot,
  "@keyora": sharedSrcRoot,
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith("@keyora/worker")) {
    throw new Error("Mobile app must not import server worker modules.");
  }
  if (moduleName.startsWith("@keyora/")) {
    const target = path.join(
      sharedSrcRoot,
      moduleName.slice("@keyora/".length),
    );
    return context.resolveRequest(context, target, platform);
  }
  if (moduleName.startsWith("@/")) {
    const target = path.join(mobileSrcRoot, moduleName.slice("@/".length));
    return context.resolveRequest(context, target, platform);
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
