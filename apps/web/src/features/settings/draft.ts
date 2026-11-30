import {
  AppSettingsPatchSchema,
  type AppSettings,
  type AppSettingsPatch,
  type AppPresence,
  type CloseBehavior,
  type SearchProvider,
  type UiLanguage,
} from "@job-finder/bridge";
import {
  aiChoiceFromSettings,
  aiSettingsFromChoice,
  choiceSetsContextSize,
  contextSizeFor,
  defaultContextSize,
  type AiChoice,
} from "./provider-choice";

/** Form state. Numbers stay strings while typing and are parsed only when saving. */
export interface SettingsDraft {
  /** The provider menu entry; Ollama is saved as the OpenAI-compatible provider. */
  aiProvider: AiChoice;
  aiModel: string;
  aiBaseUrl: string;
  aiContextSize: string;
  search: Record<SearchProvider, boolean>;
  language: UiLanguage;
  notifications: boolean;
  intervalHours: string;
  maxAgeDays: string;
  closeBehavior: CloseBehavior;
  launchAtLogin: boolean;
  presence: AppPresence;
  checkUpdates: boolean;
}

export function draftFromSettings(settings: AppSettings): SettingsDraft {
  return {
    aiProvider: aiChoiceFromSettings(settings.ai),
    aiModel: settings.ai.model,
    aiBaseUrl: settings.ai.baseUrl,
    // A hosted provider's size is set by the app; a switch to a server starts from the usual one.
    aiContextSize: String(
      choiceSetsContextSize(aiChoiceFromSettings(settings.ai))
        ? settings.ai.contextSize
        : defaultContextSize("ollama"),
    ),
    search: { ...settings.search },
    language: settings.ui.language,
    notifications: settings.notifications.enabled,
    intervalHours: String(settings.scheduler.intervalHours),
    maxAgeDays: String(settings.jobs.maxAgeDays),
    closeBehavior: settings.app.closeBehavior,
    launchAtLogin: settings.app.launchAtLogin,
    presence: settings.app.presence,
    checkUpdates: settings.updates.checkEnabled,
  };
}

/** Builds the full non-secret patch, or null when a value fails the shared settings schema. */
export function patchFromDraft(draft: SettingsDraft): AppSettingsPatch | null {
  const patch: AppSettingsPatch = {
    ai: {
      ...aiSettingsFromChoice({
        choice: draft.aiProvider,
        model: draft.aiModel,
        baseUrl: draft.aiBaseUrl,
      }),
      contextSize: contextSizeFor(draft.aiProvider, Number(draft.aiContextSize)),
    },
    // Only DuckDuckGo's switch is shown; a keyed service runs when it has a key.
    search: { ...draft.search },
    ui: { language: draft.language },
    notifications: { enabled: draft.notifications },
    scheduler: { intervalHours: Number(draft.intervalHours) },
    jobs: { maxAgeDays: Number(draft.maxAgeDays) },
    app: {
      closeBehavior: draft.closeBehavior,
      launchAtLogin: draft.launchAtLogin,
      presence: draft.presence,
    },
    updates: { checkEnabled: draft.checkUpdates },
  };
  const parsed = AppSettingsPatchSchema.safeParse(patch);
  return parsed.success ? patch : null;
}
