// protects=a scan that succeeded and found new jobs starts the scoring by itself when the AI is on and the user already agreed (or it runs on this computer), sending the saved consent; nothing starts with the AI off, without consent, after a failed scan, or when no job is new, and a failing scoring never throws;
// fails_when=the screens are not told that scores were written, or are told when nothing was written, the run scores jobs outside the profile, the background reads never score or score on every read, the AI is called with the AI off or without the stored consent, a scan that found nothing scores, a failed or cancelled scan scores, the consent is not sent, or an error escapes into the scan's end;
// no_claim=the scoring itself, which its own tests cover, and which jobs a scan finds, which the ingest tests cover;
import { describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS, aiConsentTarget, type AppSettings } from "@job-finder/bridge";
import { JobFilterSchema, type JobFilter } from "@job-finder/core/filters";
import { BACKGROUND_SCORING_EVERY_MS, createAutoScoring } from "./auto";

const PROFILE_FILTER: JobFilter = JobFilterSchema.parse({
  roles: ["Frontend Engineer"],
  places: ["Italia"],
});

function setup(options: {
  ai?: Partial<AppSettings["ai"]>;
  newJobs?: number;
  scoring?: () => Promise<unknown>;
  filter?: JobFilter | undefined;
  clock?: { now: number };
  onScored?: () => void;
}) {
  const started: unknown[] = [];
  const logs: string[] = [];
  const auto = createAutoScoring({
    settings: {
      get: async () => ({
        ...DEFAULT_APP_SETTINGS,
        ai: {
          ...DEFAULT_APP_SETTINGS.ai,
          enabled: true,
          provider: "anthropic",
          model: "m",
          ...options.ai,
        },
      }),
    },
    scoring: {
      start: async (request) => {
        started.push(request);
        return (
          options.scoring
            ? await options.scoring()
            : { ok: true, scored: 3, cached: 1, failed: 0, skipped: 0 }
        ) as never;
      },
    },
    newJobsOf: async () => options.newJobs ?? 5,
    filter: async () => ("filter" in options ? options.filter : PROFILE_FILTER),
    now: () => options.clock?.now ?? 0,
    ...(options.onScored ? { onScored: options.onScored } : {}),
    log: (_level, message) => logs.push(message),
  });
  return { auto, started, logs };
}

describe("auto scoring", () => {
  it("scores after a successful scan that found new jobs, with the consent saved for the provider", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const { auto, started, logs } = setup({ ai: { consentTarget } });

    await auto.handleRunFinished("r1", "succeeded");

    expect(started).toEqual([{ consent: true, consentTarget, filter: PROFILE_FILTER }]);
    expect(logs[0]).toContain("3 new");
  });

  it("scores with a model on this computer, which needs no consent", async () => {
    const { auto, started } = setup({
      ai: { provider: "openai-compatible", baseUrl: "http://localhost:11434/v1" },
    });
    await auto.handleRunFinished("r1", "succeeded");
    expect(started).toHaveLength(1);
  });

  it("does nothing with the AI off, without the stored consent, after a failed or cancelled scan, or when no job is new", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const off = setup({ ai: { enabled: false, consentTarget } });
    await off.auto.handleRunFinished("r", "succeeded");
    const noConsent = setup({});
    await noConsent.auto.handleRunFinished("r", "succeeded");
    const failed = setup({ ai: { consentTarget } });
    await failed.auto.handleRunFinished("r", "failed");
    await failed.auto.handleRunFinished("r", "cancelled");
    await failed.auto.handleRunFinished("r", "interrupted");
    const nothingNew = setup({ ai: { consentTarget }, newJobs: 0 });
    await nothingNew.auto.handleRunFinished("r", "succeeded");

    for (const run of [off, noConsent, failed, nothingNew]) expect(run.started).toEqual([]);
  });

  it("reports a failed or throwing scoring in the log and never throws", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const refused = setup({
      ai: { consentTarget },
      scoring: async () => ({ ok: false, code: "already-running" }),
    });
    await refused.auto.handleRunFinished("r", "succeeded");
    expect(refused.logs[0]).toContain("already-running");

    const broken = setup({
      ai: { consentTarget },
      scoring: async () => {
        throw new Error("boom");
      },
    });
    await expect(broken.auto.handleRunFinished("r", "succeeded")).resolves.toBeUndefined();
    expect(broken.logs[0]).toContain("boom");
  });

  it("scores the jobs of the profile, not the newest jobs of any role and place, and with no profile sends no filter", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const withProfile = setup({ ai: { consentTarget } });
    await withProfile.auto.handleRunFinished("r", "succeeded");
    expect((withProfile.started[0] as { filter?: JobFilter }).filter).toEqual(PROFILE_FILTER);

    const noProfile = setup({ ai: { consentTarget }, filter: undefined });
    await noProfile.auto.handleRunFinished("r", "succeeded");
    expect(noProfile.started[0]).toEqual({ consent: true, consentTarget });
  });

  it("scores after the background reads store postings, at most once every ten minutes, and only with the AI on and the consent stored", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const clock = { now: 1_000_000 };
    const run = setup({ ai: { consentTarget }, clock });

    await run.auto.handleJobsStored();
    await run.auto.handleJobsStored();
    expect(run.started).toHaveLength(1);
    expect(run.logs[0]).toContain("after a background read");

    clock.now += BACKGROUND_SCORING_EVERY_MS - 1;
    await run.auto.handleJobsStored();
    expect(run.started).toHaveLength(1);
    clock.now += 2;
    await run.auto.handleJobsStored();
    expect(run.started).toHaveLength(2);

    const off = setup({ ai: { enabled: false, consentTarget } });
    await off.auto.handleJobsStored();
    const noConsent = setup({});
    await noConsent.auto.handleJobsStored();
    expect(off.started).toEqual([]);
    expect(noConsent.started).toEqual([]);
  });

  it("scores again when the profile changes what the scores depend on, at once and without the ten-minute limit, still only with the AI on and the consent stored", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    const run = setup({ ai: { consentTarget }, clock: { now: 1_000_000 } });
    await run.auto.handleJobsStored();
    await run.auto.handleProfileChanged();
    expect(run.started).toHaveLength(2);
    expect(run.logs[1]).toContain("after the profile changed");

    const off = setup({ ai: { enabled: false, consentTarget } });
    await off.auto.handleProfileChanged();
    expect(off.started).toEqual([]);
  });

  it("tells the screens when a run wrote scores, and stays quiet when it wrote none or failed", async () => {
    const consentTarget = aiConsentTarget({ provider: "anthropic", baseUrl: "" });
    let told = 0;
    const wrote = setup({ ai: { consentTarget }, onScored: () => (told += 1) });
    await wrote.auto.handleProfileChanged();
    expect(told).toBe(1);

    const none = setup({
      ai: { consentTarget },
      onScored: () => (told += 1),
      scoring: async () => ({ ok: true, scored: 0, cached: 4, failed: 0, skipped: 0 }),
    });
    await none.auto.handleProfileChanged();
    const failed = setup({
      ai: { consentTarget },
      onScored: () => (told += 1),
      scoring: async () => ({ ok: false, code: "already-running" }),
    });
    await failed.auto.handleProfileChanged();
    expect(told).toBe(1);
  });
});
