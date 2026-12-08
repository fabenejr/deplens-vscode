// Loads the built extension with a stand-in for the editor: a dependency that
// was not bundled fails here instead of at activation.
const Module = require('node:module')
const load = Module._load
Module._load = function (request, ...rest) {
  return request === 'vscode' ? { EventEmitter: class {} } : load.call(this, request, ...rest)
}
require('../dist/extension.cjs')
