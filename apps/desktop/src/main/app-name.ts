/** The name people see: in the menu bar's About, Hide and Quit entries, and in dialogs. */
export const APP_DISPLAY_NAME = "Job Finder";

/** The part of Electron's `app` the name change touches. */
export interface NameableApp {
  getPath(name: "userData"): string;
  setName(name: string): void;
  setPath(name: "userData", path: string): void;
}

/**
 * Gives the app its display name without moving its data. Electron's menus use `app.name`, which is
 * the package name ("@job-finder/desktop") because package.json has no `productName`; adding one
 * there would also rename the data folder, which Electron derives from the name when it starts, and
 * the saved profile and database would seem to disappear. So the name is set here, and the data
 * folder is read first and pinned back after.
 */
export function setDisplayName(app: NameableApp): void {
  const userData = app.getPath("userData");
  app.setName(APP_DISPLAY_NAME);
  app.setPath("userData", userData);
}
