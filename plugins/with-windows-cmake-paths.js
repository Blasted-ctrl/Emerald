// Expo config plugin: lets the Android app build on Windows.
//
// React Native compiles autolinked native code (gesture handler, screens, ...)
// inside the app's CMake build, producing object file paths longer than the
// 260-character Windows limit. CMAKE_OBJECT_PATH_MAX makes CMake hash long
// object paths instead. The value must stay larger than the object directory
// itself (~170 chars here) or CMake gives up on shortening, and below 260.
// It has no effect on macOS, Linux or EAS builds.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '-DCMAKE_OBJECT_PATH_MAX=240';

module.exports = function withWindowsCmakePaths(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy' || cfg.modResults.contents.includes(MARKER)) return cfg;
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /defaultConfig\s*\{/,
      (match) => `${match}
        externalNativeBuild {
            cmake {
                arguments "${MARKER}"
            }
        }`,
    );
    return cfg;
  });
};
