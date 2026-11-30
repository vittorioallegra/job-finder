import { join } from "node:path";

/**
 * The tray icon file: copied next to the packaged app's resources (see `extraResources`), and read
 * from the build folder in development. macOS gets the black-on-transparent briefcase
 * (`trayTemplate.png`, with a `@2x` beside it): its "Template" name marks it as an image the system
 * paints itself, white on a dark menu bar and black on a light one, like the other menu-bar icons.
 * Windows and Linux keep the coloured app icon.
 */
export function resolveTrayIconPath(options: {
  isPackaged: boolean;
  resourcesPath: string;
  appRoot: string;
  platform: string;
}): string {
  const file = options.platform === "darwin" ? "trayTemplate.png" : "icon.png";
  return options.isPackaged
    ? join(options.resourcesPath, file)
    : join(options.appRoot, "build", file);
}
