import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { UpdateCheckResult } from "@job-finder/bridge";
import { useBridge } from "../../lib/bridge/BridgeContext";
import { Button } from "../../components/ui/Button";

type State =
  { status: "idle" } | { status: "checking" } | { status: "done"; result: UpdateCheckResult };

/**
 * Looks for a newer release when the user asks, whatever the automatic check says. The answer shows
 * to the right of the button; a newer version offers its release page.
 */
export function UpdateCheck() {
  const { t } = useTranslation();
  const bridge = useBridge();
  const [state, setState] = useState<State>({ status: "idle" });
  const [openFailed, setOpenFailed] = useState(false);

  async function check() {
    setState({ status: "checking" });
    setOpenFailed(false);
    try {
      setState({ status: "done", result: await bridge.app.checkUpdate() });
    } catch {
      setState({ status: "done", result: { state: "failed", version: "" } });
    }
  }

  async function open() {
    setOpenFailed(false);
    try {
      if (!(await bridge.app.openUpdate())) setOpenFailed(true);
    } catch {
      setOpenFailed(true);
    }
  }

  const result = state.status === "done" ? state.result : null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void check()}
        disabled={state.status === "checking"}
      >
        {state.status === "checking" ? t("settings.updates.checking") : t("settings.updates.check")}
      </Button>
      {result?.state === "up-to-date" ? (
        <p role="status" className="text-sm text-app-good">
          {t("settings.updates.upToDate", { version: result.version })}
        </p>
      ) : null}
      {result?.state === "available" ? (
        <>
          <p role="status" className="text-sm text-app-fg">
            {t("settings.updates.available", { latest: result.latest, version: result.version })}
          </p>
          <Button variant="ghost" size="sm" onClick={() => void open()}>
            {t("settings.updates.openRelease")}
          </Button>
        </>
      ) : null}
      {result?.state === "failed" ? (
        <p role="alert" className="text-sm text-app-danger">
          {t("settings.updates.failed")}
        </p>
      ) : null}
      {openFailed ? (
        <p role="alert" className="text-sm text-app-danger">
          {t("settings.updates.openFailed")}
        </p>
      ) : null}
    </div>
  );
}
