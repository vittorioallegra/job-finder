import { hasStoredAiConsent } from "@job-finder/bridge";
import type { JobFilter } from "@job-finder/core/filters";
import type { IngestRunOutcome } from "@job-finder/core/ingest/events";
import type { SettingsRepository } from "../settings/repository";
import type { ScoringService } from "./service";

export interface AutoScoringOptions {
  settings: Pick<SettingsRepository, "get">;
  scoring: Pick<ScoringService, "start">;
  /** Jobs the scan of this run found that were not stored before. */
  newJobsOf(runId: string): Promise<number>;
  /**
   * The filter of the jobs the user sees (the profile's roles, places and age limit), or undefined
   * with no profile. The run scores these: without it the newest jobs of any role and place would
   * fill the run's limit and the jobs of the profile would stay without a score.
   */
  filter(): Promise<JobFilter | undefined>;
  log(level: "info" | "warn", message: string): void;
  /** Scores were written by a run nobody asked for on screen: the lists show them after a new read. */
  onScored?: () => void;
  now?: () => number;
}

/** Postings the background reads store every half hour: scored at most this often. */
export const BACKGROUND_SCORING_EVERY_MS = 10 * 60 * 1000;

export interface AutoScoring {
  /**
   * A scan ended. When it succeeded and found new jobs, the AI is on and the user already agreed to
   * send the profile to this provider (or it runs on this computer), the open jobs are scored by
   * affinity, so the new ones are ranked when the user opens the list. Scores already stored are
   * reused, so only the jobs without one are sent to the AI.
   */
  handleRunFinished(runId: string, status: IngestRunOutcome | "interrupted"): Promise<void>;
  /**
   * The background reads (job directories, feeds, the board lists) stored postings: most of the jobs
   * of the profile come this way, not from a scan. The jobs without a score are scored, at most once
   * every ten minutes since the reads come every half hour.
   */
  handleJobsStored(): Promise<void>;
  /**
   * The profile changed in what the scores depend on (a new scoring version): every stored score
   * is for the old one, so every job of the profile is without a score until it is scored again.
   */
  handleProfileChanged(): Promise<void>;
}

/** Scores the jobs of the profile that have no score yet, by itself, when the AI is on. */
export function createAutoScoring(options: AutoScoringOptions): AutoScoring {
  const now = options.now ?? (() => Date.now());
  let lastBackgroundAt = Number.NEGATIVE_INFINITY;

  async function score(reason: string): Promise<void> {
    try {
      const { ai } = await options.settings.get();
      if (!hasStoredAiConsent(ai)) return;
      const filter = await options.filter();
      const result = await options.scoring.start({
        consent: true,
        consentTarget: ai.consentTarget,
        ...(filter === undefined ? {} : { filter }),
      });
      if (result.ok && result.scored > 0) options.onScored?.();
      options.log(
        result.ok ? "info" : "warn",
        result.ok
          ? `scored the jobs (${reason}): ${result.scored} new, ${result.cached} already scored`
          : `could not score the jobs (${reason}): ${result.code}`,
      );
    } catch (error) {
      options.log("warn", `could not score the jobs (${reason}): ${String(error)}`);
    }
  }

  return {
    async handleRunFinished(runId, status) {
      if (status !== "succeeded") return;
      try {
        if ((await options.newJobsOf(runId)) === 0) return;
      } catch (error) {
        options.log("warn", `could not count the jobs of the scan: ${String(error)}`);
        return;
      }
      await score("after a scan");
    },

    async handleProfileChanged() {
      await score("after the profile changed");
    },

    async handleJobsStored() {
      if (now() - lastBackgroundAt < BACKGROUND_SCORING_EVERY_MS) return;
      lastBackgroundAt = now();
      await score("after a background read");
    },
  };
}
