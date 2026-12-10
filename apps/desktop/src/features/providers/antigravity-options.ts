import type { EffortLevel } from "@/types/vsp";

export interface SelectOption {
  value: string;
  label: string;
}

export const SENTINEL_CLI_DEFAULT = "__cli_default__";
export const SENTINEL_CUSTOM_MODEL = "__custom_model__";

/**
 * Model identifiers reported by `agy models` (agy CLI 1.5.26).
 */
export const ANTIGRAVITY_MODEL_OPTIONS: SelectOption[] = [
  { value: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
  { value: "gemini-4-neon-xhigh", label: "Gemini 4 Neon (XHigh)" },
  { value: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)" },
  { value: "gemini-4-neon-low", label: "Gemini 4 Neon (Low)" },
  { value: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)" },
  { value: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)" },
  { value: "gemini-4-carbon-low", label: "Gemini 4 Carbon (Low)" },
  { value: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
  { value: "gemini-4-hydrogen-xhigh", label: "Gemini 4 Hydrogen (XHigh)" },
  { value: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)" },
  { value: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)" },
  { value: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)" },
  { value: "gemini-pro-orchestrator", label: "Orchestrator (Carbon)" },
  { value: "gemini-pro-orchestrator-argon", label: "Orchestrator (Argon)" },
  { value: "claude-opus-5-5-low", label: "Claude Opus 5.5 (Low)" },
  { value: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)" },
  { value: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)" },
  { value: "claude-sonnet-5-5-low", label: "Claude Sonnet 5.5 (Low)" },
  { value: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)" },
  { value: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)" },
];

/**
 * Reasoning effort values documented by `agy --help`: none|low|medium|high|xhigh|max.
 */
export const ANTIGRAVITY_EFFORT_OPTIONS: { value: EffortLevel; label: string }[] = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra High (xhigh)" },
  { value: "max", label: "Max" },
];

/**
 * Effort values documented by `kiro-cli chat --help`: low|medium|high|xhigh|max.
 */
export const KIRO_EFFORT_OPTIONS: { value: EffortLevel; label: string }[] =
  ANTIGRAVITY_EFFORT_OPTIONS.filter((opt) => opt.value !== "none");

export function isPresetAntigravityModel(model: string | null | undefined): boolean {
  if (!model) return false;
  return ANTIGRAVITY_MODEL_OPTIONS.some((opt) => opt.value === model);
}
