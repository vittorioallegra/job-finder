import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  DEFAULT_JOB_FILTER,
  filterFromPreferences,
  aiConsentTarget,
  isCloudAiEndpoint,
  type CompanyRecord,
  type IngestEvent,
  type IngestStartFailureCode,
  type JobFilter,
  type JobListItem,
  type JobSort,
  type LatestRun,
  type ScoreStartResult,
} from "@job-finder/bridge";
import { useBridge } from "../../lib/bridge/BridgeContext";
import { useApplicationGroup } from "../../lib/useApplicationGroup";
import { Briefcase, Building2, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button, buttonClass } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Drawer } from "../../components/ui/Drawer";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageHeader } from "../../components/ui/PageHeader";
import { ScoreRing } from "../../components/ui/ScoreRing";
import { CheckboxInput } from "../../components/ui/CheckboxInput";
import { JobDetail } from "./JobDetail";
import { useAiConsent } from "../../lib/useAiConsent";

interface Lists {
  companies: CompanyRecord[];
  jobs: JobListItem[];
}

type LoadState = { status: "loading" } | { status: "error" } | ({ status: "ready" } & Lists);

const SORTS: readonly JobSort[] = ["affinity", "newest"];

function isDefaultFilter(filter: JobFilter): boolean {
  // The age limit comes from the settings, not from a choice made here.
  return JSON.stringify({ ...filter, maxAgeDays: 0 }) === JSON.stringify(DEFAULT_JOB_FILTER);
}

/**
 * The ingestion run, the affinity scores and the results with their filters. Companies are managed
 * on their own screen. Progress arrives from the engine through the bridge; the log shows the events
 * of the latest run, and a finished run reloads the lists.
 */
export function JobsScreen() {
  const { t } = useTranslation();
  const bridge = useBridge();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [events, setEvents] = useState<IngestEvent[]>([]);
  // The log follows the scan: each new line scrolls it to the bottom.
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [events]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [startFailure, setStartFailure] = useState<IngestStartFailureCode | null>(null);
  const [starting, setStarting] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [providerName, setProviderName] = useState("");
  const [aiTarget, setAiTarget] = useState<string | null>(null);
  const { consent, consentTarget, setConsent } = useAiConsent(aiTarget);
  const [scoring, setScoring] = useState(false);
  // Affinity scores need an AI: with none chosen the controls give way to a pointer to Settings.
  const [aiOn, setAiOn] = useState(true);
  const [scoreResult, setScoreResult] = useState<ScoreStartResult | null>(null);

  // The filter and order the results show. The filter comes from the profile's "what you are looking for".
  const [applied, setApplied] = useState<JobFilter>(DEFAULT_JOB_FILTER);
  const [sort, setSort] = useState<JobSort>("affinity");
  const [refreshing, setRefreshing] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const readJobs = useCallback(
    (filter: JobFilter, order: JobSort) => bridge.jobs.list({ filter, sort: order }),
    [bridge],
  );

  const readLists = useCallback(
    async (filter: JobFilter, order: JobSort): Promise<Lists> => {
      const [companies, jobs] = await Promise.all([
        bridge.companies.list(),
        readJobs(filter, order),
      ]);
      return { companies, jobs };
    },
    [bridge, readJobs],
  );

  const loadAll = useCallback(async () => {
    try {
      const profile = await bridge.profile.get().catch(() => null);
      const preferences = profile?.profile.preferences ?? null;
      const settings = await bridge.settings.get().catch(() => null);
      const base = filterFromPreferences(preferences, settings?.jobs.maxAgeDays);
      const [lists, latest] = await Promise.all([
        readLists(base, "affinity"),
        bridge.ingest.latest(),
      ]);
      return {
        state: { status: "ready", ...lists } as LoadState,
        latest,
        base,
      };
    } catch {
      return {
        state: { status: "error" } as LoadState,
        latest: null as LatestRun | null,
        base: DEFAULT_JOB_FILTER,
      };
    }
  }, [bridge, readLists]);

  /** Opens the list with the profile's filter, as loaded. */
  function applyBase(base: JobFilter) {
    setApplied(base);
  }

  useEffect(() => {
    let active = true;
    void bridge.settings
      .get()
      .then((settings) => {
        if (!active) return;
        setAiOn(settings.ai.enabled);
        setCloud(isCloudAiEndpoint(settings.ai));
        setAiTarget(aiConsentTarget(settings.ai));
        setProviderName(t(`settings.ai.providers.${settings.ai.provider}`));
      })
      .catch(() => {});
    void loadAll().then(({ state, latest, base }) => {
      if (!active) return;
      applyBase(base);
      setLoad(state);
      setEvents(latest?.events ?? []);
      setActiveRunId(latest?.run.status === "running" ? latest.run.id : null);
    });
    return () => {
      active = false;
    };
  }, [bridge, loadAll, t]);

  useEffect(
    () =>
      bridge.ingest.onProgress((event) => {
        setEvents((previous) => (event.kind === "run-started" ? [event] : [...previous, event]));
        if (event.kind === "run-started") {
          setActiveRunId(event.runId);
        }
        if (event.kind === "run-finished") {
          setActiveRunId(null);
          void readLists(applied, sort).then(
            (lists) => setLoad({ status: "ready", ...lists }),
            () => setLoad({ status: "error" }),
          );
        }
      }),
    [bridge, readLists, applied, sort],
  );

  // Scores written by a background run (after a scan or a background read) show without a reload.
  useEffect(
    () =>
      bridge.jobs.onChanged(() => {
        void readLists(applied, sort).then(
          (lists) => setLoad({ status: "ready", ...lists }),
          () => undefined,
        );
      }),
    [bridge, readLists, applied, sort],
  );

  // A notification opens `?new=1` (new jobs only). The link is cleared once applied, so the filter is
  // set once per click. The apply step reads the current state through a ref, so the effect runs only
  // when the link or the load state changes.
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const wantsNew = params.get("new") === "1";
  const applyLink = useRef<() => void>(() => {});
  useEffect(() => {
    applyLink.current = () => {
      const filter: JobFilter = { ...applied, newOnly: true };
      setParams({}, { replace: true });
      setApplied(filter);
      void readJobs(filter, sort).then(
        (jobs) =>
          setLoad((previous) => (previous.status === "ready" ? { ...previous, jobs } : previous)),
        () => setLoad({ status: "error" }),
      );
    };
  });
  useEffect(() => {
    if (!wantsNew || load.status !== "ready") return;
    applyLink.current();
  }, [load.status, wantsNew]);

  function retry() {
    setLoad({ status: "loading" });
    void loadAll().then(({ state, latest, base }) => {
      applyBase(base);
      setLoad(state);
      setEvents(latest?.events ?? []);
      setActiveRunId(latest?.run.status === "running" ? latest.run.id : null);
    });
  }

  /** Reloads the job list for a filter and order, keeping the companies already read. */
  async function refreshJobs(filter: JobFilter, order: JobSort) {
    setRefreshing(true);
    try {
      const jobs = await readJobs(filter, order);
      setLoad((previous) => (previous.status === "ready" ? { ...previous, jobs } : previous));
    } catch {
      setLoad({ status: "error" });
    } finally {
      setRefreshing(false);
    }
  }

  function changeSort(next: JobSort) {
    setSort(next);
    void refreshJobs(applied, next);
  }

  function jobsChanged() {
    void refreshJobs(applied, sort);
  }

  async function startScan() {
    setStarting(true);
    setStartFailure(null);
    try {
      const result = await bridge.ingest.start();
      if (result.ok) {
        setActiveRunId(result.runId);
      } else {
        setStartFailure(result.code);
      }
    } catch {
      setStartFailure("engine-unavailable");
    } finally {
      setStarting(false);
    }
  }

  /**
   * Scores the jobs that pass the hard filters of the results, the listed ones first. The lists reload
   * afterwards, since a partial run still stores scores.
   */
  async function scoreJobs() {
    setScoring(true);
    setScoreResult(null);
    const visibleJobIds = load.status === "ready" ? load.jobs.map((job) => job.id) : [];
    try {
      setScoreResult(
        await bridge.scores.start({ consent, consentTarget, filter: applied, visibleJobIds }),
      );
    } catch {
      setScoreResult({ ok: false, code: "engine-unavailable" });
    }
    try {
      const lists = await readLists(applied, sort);
      setLoad({ status: "ready", ...lists });
    } catch {
      setLoad({ status: "error" });
    } finally {
      setScoring(false);
    }
  }

  function cancelScan() {
    if (activeRunId === null) return;
    bridge.ingest.cancel(activeRunId).catch(() => {});
  }

  /** Companies done of the run's total, from its events: a scan or a failure ends a company. */
  const scanProgress = (() => {
    const started = events.find((event) => event.kind === "run-started");
    const total = started?.kind === "run-started" ? started.companyCount : undefined;
    if (total === undefined || total === 0) return null;
    const done = new Set(
      events.flatMap((event) =>
        event.kind === "company-scanned" || event.kind === "company-failed"
          ? [event.companyId]
          : [],
      ),
    ).size;
    return { done: Math.min(done, total), total };
  })();

  function describeEvent(event: IngestEvent): string {
    switch (event.kind) {
      case "run-started":
        return t("jobs.log.runStarted");
      case "company-started":
        return t("jobs.log.companyStarted", { company: event.companyName });
      case "company-scanned":
        return t("jobs.log.companyScanned", {
          company: event.companyName,
          postings: event.jobCount,
          closed: event.closedCount,
        });
      case "company-failed":
        return t("jobs.log.companyFailed", {
          company: event.companyName,
          reason: t(`jobs.log.reasons.${event.code}`, {
            defaultValue: t("jobs.log.reasons.unknown"),
          }),
        });
      case "run-finished":
        return t("jobs.log.runFinished", {
          status: t(`jobs.log.statuses.${event.status}`, { defaultValue: event.status }),
        });
    }
  }

  const newCount = load.status === "ready" ? load.jobs.filter((job) => job.isNew).length : 0;

  return (
    <main className="flex flex-col gap-8">
      <PageHeader
        title={t("jobs.title")}
        description={
          load.status === "ready"
            ? t("jobs.subtitle", { count: load.jobs.length, fresh: newCount })
            : undefined
        }
        actions={
          load.status === "ready" ? (
            <>
              {aiOn ? (
                <Button
                  variant="secondary"
                  onClick={() => void scoreJobs()}
                  disabled={scoring || load.jobs.length === 0}
                >
                  <Sparkles aria-hidden="true" className="size-4" strokeWidth={1.8} />
                  {t("jobs.score.start")}
                </Button>
              ) : null}
              {activeRunId === null ? (
                <Button
                  onClick={() => void startScan()}
                  disabled={starting || load.companies.length === 0}
                >
                  <RefreshCw aria-hidden="true" className="size-4" strokeWidth={1.8} />
                  {starting ? t("jobs.scan.starting") : t("jobs.scan.start")}
                </Button>
              ) : (
                <Button variant="secondary" onClick={cancelScan}>
                  {t("jobs.scan.cancel")}
                </Button>
              )}
            </>
          ) : null
        }
      />

      {load.status === "loading" ? (
        <p role="status" className="text-app-muted">
          {t("jobs.loading")}
        </p>
      ) : null}

      {load.status === "error" ? (
        <EmptyState
          role="alert"
          title={t("jobs.loadFailed")}
          action={
            <Button variant="secondary" onClick={retry}>
              {t("jobs.retry")}
            </Button>
          }
        />
      ) : null}

      {load.status === "ready" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card as="section" aria-labelledby="jobs-scan-title" className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`size-2.5 rounded-full ${
                    activeRunId === null ? "bg-app-subtle" : "animate-pulse bg-app-accent"
                  }`}
                />
                <h2 id="jobs-scan-title" className="font-sans text-base font-semibold">
                  {t("jobs.scan.heading")}
                </h2>
                <p role="status" className="ml-auto text-[13px] text-app-muted">
                  {activeRunId === null
                    ? t("jobs.scan.idle")
                    : scanProgress !== null
                      ? t("jobs.scan.runningProgress", scanProgress)
                      : t("jobs.scan.running")}
                </p>
              </div>
              {activeRunId !== null && scanProgress !== null ? (
                <div
                  role="progressbar"
                  aria-label={t("jobs.scan.progressLabel")}
                  aria-valuemin={0}
                  aria-valuemax={scanProgress.total}
                  aria-valuenow={scanProgress.done}
                  className="h-1.5 overflow-hidden rounded-full bg-app-sunken"
                >
                  <div
                    className="h-full rounded-full bg-app-accent transition-[width]"
                    style={{ width: `${(scanProgress.done / scanProgress.total) * 100}%` }}
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-app-sunken p-3">
                <Building2
                  aria-hidden="true"
                  className="size-4 text-app-accent"
                  strokeWidth={1.8}
                />
                <p className="flex-1 text-[13px] text-app-fg">
                  {t("jobs.discover.companies", { count: load.companies.length })}
                </p>
                <Link to="/companies" className={buttonClass("secondary", "sm")}>
                  {t("jobs.discover.manage")}
                </Link>
              </div>
              {startFailure ? (
                <p role="alert" className="text-[13px] text-app-danger">
                  {t(
                    startFailure === "already-running"
                      ? "jobs.scan.alreadyRunning"
                      : "jobs.scan.engineUnavailable",
                  )}
                </p>
              ) : null}
              <details
                className="group"
                open={events.length > 0 && activeRunId !== null}
                // A log opened by hand starts at its newest line too.
                onToggle={() => {
                  const log = logRef.current;
                  if (log) log.scrollTop = log.scrollHeight;
                }}
              >
                <summary
                  id="jobs-log-title"
                  className="cursor-pointer text-[13px] text-app-muted select-none hover:text-app-fg"
                >
                  {t("jobs.log.heading")}
                </summary>
                {events.length === 0 ? (
                  <p className="mt-2 text-[13px] text-app-muted">{t("jobs.log.empty")}</p>
                ) : (
                  <ol
                    ref={logRef}
                    aria-labelledby="jobs-log-title"
                    aria-live="polite"
                    className="mt-2 flex max-h-48 flex-col gap-1 overflow-auto rounded-lg bg-app-sunken p-3 font-mono text-xs text-app-fg"
                  >
                    {events.map((event) => (
                      <li key={`${event.runId}-${event.seq}`}>{describeEvent(event)}</li>
                    ))}
                  </ol>
                )}
              </details>
            </Card>

            <Card as="section" aria-labelledby="jobs-score-title" className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Sparkles aria-hidden="true" className="size-4 text-app-accent" strokeWidth={1.8} />
                <h2 id="jobs-score-title" className="font-sans text-base font-semibold">
                  {t("jobs.score.heading")}
                </h2>
              </div>
              <p className="text-[13px] text-app-muted">
                {aiOn ? t("jobs.score.intro") : t("jobs.score.off")}
              </p>
              {!aiOn ? (
                <Link to="/settings" className="text-[13px] text-app-accent underline">
                  {t("jobs.score.openSettings")}
                </Link>
              ) : null}
              {aiOn && cloud ? (
                <div className="flex flex-col gap-2 rounded-lg bg-app-sunken p-3">
                  <p className="text-[13px] text-app-fg">
                    {t("jobs.score.consentNote", { provider: providerName })}
                  </p>
                  <CheckboxInput
                    label={t("jobs.score.consent", { provider: providerName })}
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                  />
                </div>
              ) : null}
              {load.jobs.length === 0 ? (
                <p className="text-[13px] text-app-muted">{t("jobs.score.needJobs")}</p>
              ) : null}
              {scoring ? (
                <p role="status" className="text-[13px] text-app-muted">
                  {t("jobs.score.running")}
                </p>
              ) : null}
              {scoreResult?.ok === true ? (
                <p role="status" className="text-[13px] text-app-good">
                  {t("jobs.score.done", {
                    scored: scoreResult.scored,
                    cached: scoreResult.cached,
                    failed: scoreResult.failed,
                    skipped: scoreResult.skipped,
                  })}
                </p>
              ) : null}
              {scoreResult?.ok === false ? (
                <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="text-[13px] text-app-danger">
                    {t(`jobs.score.failures.${scoreResult.code}`, {
                      defaultValue: t("jobs.score.failures.unknown"),
                    })}
                  </p>
                  {scoreResult.code === "ai-unavailable" ? (
                    <Link to="/settings" className="text-[13px] text-app-accent underline">
                      {t("jobs.score.openSettings")}
                    </Link>
                  ) : null}
                  {scoreResult.code === "no-profile" ? (
                    <Link to="/profile" className="text-[13px] text-app-accent underline">
                      {t("jobs.score.openProfile")}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </Card>
          </div>

          <section aria-labelledby="jobs-results-title" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="jobs-results-title" className="sr-only">
                {t("jobs.results.heading")}
              </h2>
              <div role="group" aria-label={t("jobs.sort.label")} className="flex flex-wrap gap-2">
                {SORTS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={sort === option}
                    onClick={() => changeSort(option)}
                    className={`rounded-full px-3.5 py-1.5 text-[13px] transition-colors ${
                      sort === option
                        ? "bg-app-accent text-app-accent-fg"
                        : "bg-app-sunken text-app-muted hover:text-app-fg"
                    }`}
                  >
                    {t(`jobs.sort.${option}`)}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              {refreshing ? (
                <p role="status" className="text-[13px] text-app-muted">
                  {t("jobs.loading")}
                </p>
              ) : null}
            </div>

            {load.jobs.length === 0 ? (
              <EmptyState
                icon={<Briefcase aria-hidden="true" className="size-5" strokeWidth={1.8} />}
                title={t(isDefaultFilter(applied) ? "jobs.results.empty" : "jobs.results.noMatch")}
                body={
                  applied.places.length > 0 && !isDefaultFilter(applied)
                    ? t("jobs.results.noMatchPlaces", { places: applied.places.join(", ") })
                    : undefined
                }
                action={
                  applied.places.length > 0 && !isDefaultFilter(applied) ? (
                    <Link to="/companies" className={buttonClass("secondary", "sm")}>
                      {t("jobs.results.openSources")}
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <ul
                className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]"
                aria-label={t("jobs.results.heading")}
              >
                {load.jobs.map((job) => (
                  <JobCard key={job.id} job={job} onOpen={() => setSelectedJobId(job.id)} />
                ))}
              </ul>
            )}
          </section>

          {selectedJobId !== null ? (
            <Drawer label={t("jobs.detail.heading")} onClose={() => setSelectedJobId(null)}>
              <JobDetail
                key={selectedJobId}
                jobId={selectedJobId}
                onChanged={jobsChanged}
                onClose={() => setSelectedJobId(null)}
                onOpenApplication={(id) => navigate(`/applications?open=${id}`)}
              />
            </Drawer>
          ) : null}
        </>
      ) : null}
    </main>
  );
}

function JobCard({ job, onOpen }: { job: JobListItem; onOpen: () => void }) {
  const { t } = useTranslation();
  const application = useApplicationGroup(job.applicationStatus ?? "bookmarked", job.applicationId);
  return (
    <Card as="li" className={`flex flex-col gap-3 ${job.dismissed ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3.5">
        <ScoreRing
          score={job.score}
          label={
            job.score === null
              ? t("jobs.results.notScored")
              : t("jobs.results.affinity", { score: job.score })
          }
        />
        <div className="min-w-0">
          <p className="text-[17px] leading-snug font-semibold text-app-fg">{job.title}</p>
          <p className="mt-0.5 truncate text-[13px] text-app-muted">
            {job.companyName} ·{" "}
            {job.locations.length > 0 ? job.locations.join(" / ") : t("jobs.results.noLocation")}
          </p>
        </div>
      </div>
      {job.explanation ? (
        <p className="line-clamp-3 border-l-[3px] border-app-accent-soft pl-2.5 text-[13px] text-app-muted">
          {job.explanation}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Badge>{t(`jobs.results.workMode.${job.workMode}`)}</Badge>
        {job.isNew ? <Badge tone="accent">{t("jobs.results.new")}</Badge> : null}
        {job.dismissed ? <Badge>{t("jobs.results.dismissed")}</Badge> : null}
        {job.applicationStatus !== null ? (
          <Badge tone="accent">
            {t("jobs.results.applicationStatus", {
              status: application.label,
            })}
          </Badge>
        ) : null}
      </div>
      <div className="mt-auto flex items-center justify-end border-t border-dashed border-app-border pt-3">
        <Button
          size="sm"
          aria-label={t("jobs.results.openJob", { title: job.title })}
          onClick={onOpen}
        >
          {t("jobs.results.open")}
        </Button>
      </div>
    </Card>
  );
}
