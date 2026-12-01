// Expo config plugin: signs local release builds with Emerald's permanent key.
//
// The keystore path and passwords come from Gradle properties
// (EMERALD_RELEASE_STORE_FILE, EMERALD_RELEASE_STORE_PASSWORD,
// EMERALD_RELEASE_KEY_ALIAS, EMERALD_RELEASE_KEY_PASSWORD), normally kept in
// %USERPROFILE%\.gradle\gradle.properties by scripts/create-release-key.ps1.
// Nothing secret is stored in the repository.
//
// If the properties are missing, a release build fails with a clear message
// instead of silently falling back to the public debug key, which would make
// the APK unable to update an installed copy later.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = 'EMERALD_RELEASE_STORE_FILE';

const SIGNING_CONFIG = `
        release {
            if (project.hasProperty('EMERALD_RELEASE_STORE_FILE')) {
                storeFile file(EMERALD_RELEASE_STORE_FILE)
                storePassword EMERALD_RELEASE_STORE_PASSWORD
                keyAlias EMERALD_RELEASE_KEY_ALIAS
                keyPassword EMERALD_RELEASE_KEY_PASSWORD
            }
        }`;

const GUARD = `
// Refuse to produce a release APK signed with anything but Emerald's own key.
gradle.taskGraph.whenReady { graph ->
    def wantsRelease = graph.allTasks.any { it.name.toLowerCase().contains('release') && it.project == project }
    if (wantsRelease && !project.hasProperty('${MARKER}')) {
        throw new GradleException("Emerald release signing is not set up. Run scripts/create-release-key.ps1 first (see README).")
    }
}
`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (cfg.modResults.language !== 'groovy' || src.includes(MARKER)) return cfg;

    // 1. Add a release signing config next to the template's debug one.
    src = src.replace(/signingConfigs\s*\{/, (m) => `${m}${SIGNING_CONFIG}`);

    // 2. Point the release build type at it (the template uses the debug key).
    src = src.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release',
    );

    // 3. Fail loudly instead of producing an unusable release.
    src += GUARD;
    cfg.modResults.contents = src;
    return cfg;
  });
};
