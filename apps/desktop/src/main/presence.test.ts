// protects=on macOS the app shows in the Dock, the menu bar or both as chosen, the menu-bar icon is made or removed with it, the Dock icon stays when the menu-bar icon alone was asked for but could not be made, and on every other system nothing changes;
// fails_when=a choice puts the app where it was not asked, the Dock is hidden with no menu-bar icon to bring the app back, or another system loses its tray icon;
// no_claim=how the Dock and the menu bar look and behave, which only running the app on macOS shows;
import { describe, expect, it } from "vitest";
import { applyPresence, presenceTargets } from "./presence";

function setup(options: { trayWorks?: boolean; platform?: string } = {}) {
  const calls: string[] = [];
  const dock = {
    show: () => calls.push("dock:show"),
    hide: () => calls.push("dock:hide"),
  };
  const run = (presence: "both" | "dock" | "menu-bar") =>
    applyPresence({
      presence,
      platform: options.platform ?? "darwin",
      dock: options.platform === "linux" ? undefined : dock,
      setTray: (visible) => {
        calls.push(`tray:${visible ? "on" : "off"}`);
        return visible && options.trayWorks !== false;
      },
    });
  return { calls, run };
}

describe("where the app shows", () => {
  it("maps each choice to the Dock and the menu bar on macOS, and keeps both everywhere else", () => {
    expect(presenceTargets("both", "darwin")).toEqual({ dock: true, tray: true });
    expect(presenceTargets("dock", "darwin")).toEqual({ dock: true, tray: false });
    expect(presenceTargets("menu-bar", "darwin")).toEqual({ dock: false, tray: true });
    for (const platform of ["win32", "linux"]) {
      for (const choice of ["both", "dock", "menu-bar"] as const) {
        expect(presenceTargets(choice, platform)).toEqual({ dock: true, tray: true });
      }
    }
  });

  it("shows or hides the Dock icon and the menu-bar icon as chosen", () => {
    const both = setup();
    both.run("both");
    expect(both.calls).toEqual(["tray:on", "dock:show"]);

    const dockOnly = setup();
    dockOnly.run("dock");
    expect(dockOnly.calls).toEqual(["tray:off", "dock:show"]);

    const barOnly = setup();
    barOnly.run("menu-bar");
    expect(barOnly.calls).toEqual(["tray:on", "dock:hide"]);
  });

  it("keeps the Dock icon when the menu-bar icon alone was asked for but could not be made", () => {
    const run = setup({ trayWorks: false });
    run.run("menu-bar");
    expect(run.calls).toEqual(["tray:on", "dock:show"]);
  });

  it("leaves the Dock alone outside macOS but keeps the tray icon", () => {
    const run = setup({ platform: "win32" });
    run.run("menu-bar");
    expect(run.calls).toEqual(["tray:on"]);
  });
});
