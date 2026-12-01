// Expo config plugin: lets the Android app build on Windows.
//
// React Native compiles autolinked native code (gesture handler, screens, ...)
// inside the app's CMake build, producing object file paths longer than the
// 260-character Windows limit. CMAKE_OBJECT_PATH_MAX makes CMake replace a long
// object path's directories with a 32-character hash.
//
// CMake only shortens when the hash plus the file name fits in the space left
// after the object directory (~170 characters for release builds here), so the
// value must leave room for that (~75 characters) while staying under 260.
// It has no effect on macOS, Linux or EAS builds.
const { withAppBuildGradle } = require('expo/config-plugins');

const VALUE = 255;
const PATTERN = /-DCMAKE_OBJECT_PATH_MAX=\d+/;

module.exports = function withWindowsCmakePaths(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') return cfg;
    const src = cfg.modResults.contents;
    if (PATTERN.test(src)) {
      cfg.modResults.contents = src.replace(PATTERN, `-DCMAKE_OBJECT_PATH_MAX=${VALUE}`);
      return cfg;
    }
    cfg.modResults.contents = src.replace(
      /defaultConfig\s*\{/,
      (match) => `${match}
        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_OBJECT_PATH_MAX=${VALUE}"
            }
        }`,
    );
    return cfg;
  });
};
