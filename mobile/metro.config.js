const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
// Only the shared code is outside the mobile package. Keep Desktop's React, native
// projects and the design gallery out of the bundle.
config.watchFolders = ['../packages', '../src/shared'].map(dir => path.resolve(__dirname, dir))
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')]
module.exports = config
