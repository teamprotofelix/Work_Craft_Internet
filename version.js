(function (root) {
  'use strict';
  const version = '4.3.3';
  root.WORKCRAFT_VERSION = version;
  if (typeof module === 'object' && module.exports) module.exports = version;
})(typeof window !== 'undefined' ? window : globalThis);
