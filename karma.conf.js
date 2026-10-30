// Karma configuration for the Angular unit tests (Chrome headless).
// The only addition to Angular's defaults: serve sql.js's WebAssembly binary so
// repository tests run against a real SQLite engine.
module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('@angular-devkit/build-angular/plugins/karma'),
    ],
    files: [
      { pattern: 'node_modules/sql.js/dist/sql-wasm-browser.wasm', included: false, served: true, watched: false },
    ],
    mime: { 'application/wasm': ['wasm'] },
    client: { jasmine: { random: true }, clearContext: false },
    jasmineHtmlReporter: { suppressAll: true },
    coverageReporter: {
      dir: require('path').join(__dirname, './coverage/app'),
      subdir: '.',
      reporters: [{ type: 'text-summary' }],
    },
    reporters: ['progress', 'kjhtml'],
    browsers: ['ChromeHeadless'],
    restartOnFileChange: true,
  });
};
