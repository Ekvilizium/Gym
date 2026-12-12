const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withWindowsCMake(config) {
  return withAppBuildGradle(config, mod => {
    const file = mod.modResults;
    if (process.platform === 'win32' && !file.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      file.contents = file.contents.replace('    defaultConfig {', "    defaultConfig {\n        externalNativeBuild { cmake { arguments '-DCMAKE_OBJECT_PATH_MAX=220' } }");
    }
    return mod;
  });
};
