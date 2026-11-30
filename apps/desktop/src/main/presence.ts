import type { AppPresence } from "@job-finder/bridge";

/** What shows the app: its Dock icon and its menu-bar (tray) icon. */
export interface PresenceTargets {
  dock: boolean;
  tray: boolean;
}

/**
 * Where the app shows for a choice. Only macOS has both a Dock and a menu bar to choose between:
 * everywhere else the app keeps its tray icon and the taskbar entry it has always had.
 */
export function presenceTargets(presence: AppPresence, platform: string): PresenceTargets {
  if (platform !== "darwin") return { dock: true, tray: true };
  return { dock: presence !== "menu-bar", tray: presence !== "dock" };
}

export interface PresenceDeps {
  presence: AppPresence;
  platform: string;
  /** The Dock icon (macOS only). */
  dock: { show(): unknown; hide(): void } | undefined;
  /** Shows or removes the menu-bar icon; resolves to whether it is there afterwards. */
  setTray(visible: boolean): boolean;
}

/**
 * Puts the Dock icon and the menu-bar icon as the choice says. If the menu-bar icon was asked for
 * alone but could not be made, the Dock icon stays: with neither, nothing would bring the app back.
 */
export function applyPresence(deps: PresenceDeps): void {
  const targets = presenceTargets(deps.presence, deps.platform);
  const trayShown = deps.setTray(targets.tray);
  if (deps.platform !== "darwin" || deps.dock === undefined) return;
  if (targets.dock || !trayShown) void deps.dock.show();
  else deps.dock.hide();
}
