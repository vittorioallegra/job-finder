// protects=the tray icon is read from the packaged resources when installed and from the build folder in development;
// fails_when=macOS gets the coloured icon instead of the template one, Windows or Linux get the template one, the installed app looks for the icon in the source tree, or development looks in the resources folder;
// no_claim=that the icon file exists in the packaged app is checked by the packaged smoke test and the build configuration, not here.
import { describe, expect, it } from "vitest";
import { resolveTrayIconPath } from "./icon";

describe("tray icon path", () => {
  const folders = { resourcesPath: "/app/resources", appRoot: "/src/desktop" };

  it("uses the resources folder when packaged and the build folder in development", () => {
    expect(resolveTrayIconPath({ ...folders, isPackaged: true, platform: "win32" })).toBe(
      "/app/resources/icon.png",
    );
    expect(resolveTrayIconPath({ ...folders, isPackaged: false, platform: "linux" })).toBe(
      "/src/desktop/build/icon.png",
    );
  });

  it("gives macOS the template image, which the system paints white or black, and the other systems the coloured icon", () => {
    expect(resolveTrayIconPath({ ...folders, isPackaged: true, platform: "darwin" })).toBe(
      "/app/resources/trayTemplate.png",
    );
    expect(resolveTrayIconPath({ ...folders, isPackaged: false, platform: "darwin" })).toBe(
      "/src/desktop/build/trayTemplate.png",
    );
  });
});
