// Pre-flight of the acceptance scripts: can Playwright start each browser? Starts and closes it, nothing else;
// needs no stack. Prints one line per browser and exits 1 when one does not start.
//
//   node browsers.mjs [chromium|firefox|both]     (default: both)
//
// When one is missing, install the build of the pinned playwright-core (the revision must match):
//   npx playwright@1.56.1 install chromium firefox
// A Chromium of the system (CHROMIUM_PATH, /usr/bin/chromium, ...) is used first, see lib.mjs.
import { launch } from "./lib.mjs";

const which = process.argv[2] ?? "both";
if (!["chromium", "firefox", "both"].includes(which)) {
  console.error(`usage: node browsers.mjs [chromium|firefox|both], got ${which}`);
  process.exit(2);
}
const browsers = which === "both" ? ["chromium", "firefox"] : [which];

let missing = 0;
for (const name of browsers) {
  try {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one browser at a time
    const browser = await launch(name);
    console.log(`ok       ${name} ${browser.version()}`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one browser at a time
    await browser.close();
  } catch (error) {
    missing += 1;
    console.log(`MISSING  ${name}: ${String(error.message ?? error).split("\n")[0]}`);
  }
}
if (missing > 0) console.log("install: npx playwright@1.56.1 install chromium firefox (see README.md, Browsers)");
process.exit(missing > 0 ? 1 : 0);
