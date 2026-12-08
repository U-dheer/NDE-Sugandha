const Module = require('module');
const path = require('path');

const dbModulePath = path.resolve(__dirname, '../config/db.js');
const mockDbPath = path.resolve(__dirname, 'testMocks/db.js');
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
  const resolved = originalResolveFilename.call(this, request, parent, isMain, options);
  if (resolved === dbModulePath) {
    return mockDbPath;
  }
  return resolved;
};
