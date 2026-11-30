// protects=the app is named "Job Finder" for the menus while the data folder stays exactly where it was before the name changed, so the saved profile and database are still found;
// fails_when=the name is not set, the data folder is read after the name changed (and so follows it), or it is not pinned back after the rename;
// no_claim=what Electron's own menus show, which only running the app on macOS shows;
import { describe, expect, it } from "vitest";
import { APP_DISPLAY_NAME, setDisplayName, type NameableApp } from "./app-name";

describe("display name", () => {
  it("sets the name for the menus and keeps the data folder where it was, even when Electron derives the folder from the name", () => {
    let name = "@job-finder/desktop";
    let userData = "/data/@job-finder/desktop";
    const calls: string[] = [];
    const app: NameableApp = {
      getPath: () => userData,
      setName: (next) => {
        calls.push(`setName:${next}`);
        name = next;
        // A change of name moves the default folder: this is what the fix guards against.
        userData = `/data/${next}`;
      },
      setPath: (_key, path) => {
        calls.push(`setPath:${path}`);
        userData = path;
      },
    };

    setDisplayName(app);

    expect(name).toBe("Job Finder");
    expect(APP_DISPLAY_NAME).toBe("Job Finder");
    expect(userData).toBe("/data/@job-finder/desktop");
    expect(calls).toEqual(["setName:Job Finder", "setPath:/data/@job-finder/desktop"]);
  });
});
