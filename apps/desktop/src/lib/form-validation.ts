export type FieldErrors<K extends string> = Partial<Record<K, string>>;

export function validateRequired(value: string, label: string): string | undefined {
  if (!value.trim()) {
    return `${label} is required.`;
  }
  return undefined;
}

export function validateTimeoutSeconds(value: number | string): string | undefined {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return "Timeout must be a whole number of seconds.";
  }
  if (num < 5 || num > 3600) {
    return "Timeout must be between 5 and 3600 seconds.";
  }
  return undefined;
}

export function validateSlugOptional(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(trimmed)) {
    return "Use lowercase letters, numbers, hyphens, or underscores.";
  }
  return undefined;
}

export function validateVersionRequired(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Version is required.";
  }
  if (trimmed.length > 64) {
    return "Version must be 64 characters or fewer.";
  }
  return undefined;
}

export function hasErrors<K extends string>(errors: FieldErrors<K>): boolean {
  return Object.values(errors).some(Boolean);
}
