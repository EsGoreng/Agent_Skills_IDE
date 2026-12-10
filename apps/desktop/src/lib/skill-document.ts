import yaml from "js-yaml";
import type {
  SkillFrontmatter,
  SkillSection,
  SkillValidationResult,
  ValidationIssue,
} from "@/types/vsp";

export interface ParsedSkillModel {
  rawMarkdown: string;
  frontmatter: SkillFrontmatter;
  preamble: string;
  sections: SkillSection[];
  body: string;
  hasFrontmatter: boolean;
  parseStatus: "ok" | "warning" | "invalid_frontmatter";
  parseError: string | null;
  validation: SkillValidationResult;
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const HEADING_RE = /^##[ \t]+(.+?)\s*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

function parseSections(body: string): { preamble: string; sections: SkillSection[] } {
  const lines = body.split("\n");
  let preambleLines: string[] = [];
  const sections: SkillSection[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const match = HEADING_RE.exec(line);
    if (match) {
      if (currentTitle === null) {
        preambleLines = currentLines;
      } else {
        sections.push({
          id: `sec-${sections.length + 1}`,
          title: currentTitle,
          content: currentLines.join("\n").replace(/^\n+|\n+$/g, ""),
        });
      }
      currentTitle = match[1].trim();
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (currentTitle === null) {
    preambleLines = currentLines;
  } else {
    sections.push({
      id: `sec-${sections.length + 1}`,
      title: currentTitle,
      content: currentLines.join("\n").replace(/^\n+|\n+$/g, ""),
    });
  }

  return {
    preamble: preambleLines.join("\n").replace(/^\n+|\n+$/g, ""),
    sections,
  };
}

export function validateParsedSkill(model: Omit<ParsedSkillModel, "validation">): SkillValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (model.parseStatus === "invalid_frontmatter") {
    errors.push({
      severity: "error",
      field: "frontmatter",
      message: model.parseError ?? "Invalid YAML frontmatter.",
      line: 1,
    });
  } else if (!model.hasFrontmatter) {
    errors.push({
      severity: "error",
      field: "frontmatter",
      message: "SKILL.md must begin with YAML frontmatter ('--- ... ---').",
      line: 1,
    });
  }

  if (model.hasFrontmatter && model.parseStatus === "ok") {
    if (!model.frontmatter.name.trim()) {
      errors.push({
        severity: "error",
        field: "name",
        message: "Frontmatter 'name' is required.",
        line: null,
      });
    }
    if (!model.frontmatter.description.trim()) {
      errors.push({
        severity: "error",
        field: "description",
        message: "Frontmatter 'description' is required.",
        line: null,
      });
    }
    if (!model.frontmatter.version.trim()) {
      errors.push({
        severity: "error",
        field: "version",
        message: "Frontmatter 'version' is required.",
        line: null,
      });
    } else if (!SEMVER_RE.test(model.frontmatter.version.trim())) {
      warnings.push({
        severity: "warning",
        field: "version",
        message: "Version does not follow semantic versioning (e.g. 0.1.0).",
        line: null,
      });
    }
  }

  if (!model.body.trim()) {
    errors.push({
      severity: "error",
      field: "body",
      message: "Skill instructions body cannot be empty.",
      line: null,
    });
  } else if (model.sections.length === 0) {
    warnings.push({
      severity: "warning",
      field: "sections",
      message: "No '##' Markdown sections detected; Visual Editor works best with '##' headings.",
      line: null,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function parseSkillMarkdown(rawMarkdown: string, fallbackName = ""): ParsedSkillModel {
  const normalized = rawMarkdown.replace(/\r\n/g, "\n");
  const match = FRONTMATTER_RE.exec(normalized);

  if (!match) {
    const { preamble, sections } = parseSections(normalized);
    const partial: Omit<ParsedSkillModel, "validation"> = {
      rawMarkdown: normalized,
      frontmatter: {
        name: fallbackName,
        description: "",
        version: "0.1.0",
        tags: [],
        extra: {},
      },
      preamble,
      sections,
      body: normalized.trim(),
      hasFrontmatter: false,
      parseStatus: "warning",
      parseError: "Missing YAML frontmatter delimited by '---'.",
    };
    return { ...partial, validation: validateParsedSkill(partial) };
  }

  const yamlText = match[1];
  const body = normalized.slice(match[0].length);
  const { preamble, sections } = parseSections(body);

  let loaded: unknown;
  try {
    loaded = yaml.load(yamlText);
  } catch (err) {
    const partial: Omit<ParsedSkillModel, "validation"> = {
      rawMarkdown: normalized,
      frontmatter: {
        name: fallbackName,
        description: "",
        version: "0.1.0",
        tags: [],
        extra: {},
      },
      preamble,
      sections,
      body: body.trim(),
      hasFrontmatter: true,
      parseStatus: "invalid_frontmatter",
      parseError: err instanceof Error ? `Invalid YAML frontmatter: ${err.message}` : "Invalid YAML frontmatter.",
    };
    return { ...partial, validation: validateParsedSkill(partial) };
  }

  const record = (loaded ?? {}) as Record<string, unknown>;
  if (typeof record !== "object" || Array.isArray(record)) {
    const partial: Omit<ParsedSkillModel, "validation"> = {
      rawMarkdown: normalized,
      frontmatter: {
        name: fallbackName,
        description: "",
        version: "0.1.0",
        tags: [],
        extra: {},
      },
      preamble,
      sections,
      body: body.trim(),
      hasFrontmatter: true,
      parseStatus: "invalid_frontmatter",
      parseError: "YAML frontmatter must be a key-value mapping.",
    };
    return { ...partial, validation: validateParsedSkill(partial) };
  }

  const knownKeys = new Set(["name", "description", "version", "tags"]);
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (!knownKeys.has(k)) {
      extra[k] = v;
    }
  }

  const rawTags = record.tags;
  const tags = Array.isArray(rawTags) ? rawTags.map((t) => String(t)) : [];

  const partial: Omit<ParsedSkillModel, "validation"> = {
    rawMarkdown: normalized,
    frontmatter: {
      name: typeof record.name === "string" ? record.name : String(record.name ?? fallbackName),
      description: typeof record.description === "string" ? record.description : String(record.description ?? ""),
      version: typeof record.version === "string" ? record.version : String(record.version ?? "0.1.0"),
      tags,
      extra,
    },
    preamble,
    sections,
    body: body.trim(),
    hasFrontmatter: true,
    parseStatus: "ok",
    parseError: null,
  };
  return { ...partial, validation: validateParsedSkill(partial) };
}

export function serializeSkillDocument(input: {
  frontmatter: SkillFrontmatter;
  preamble: string;
  sections: SkillSection[];
}): string {
  const fmPayload: Record<string, unknown> = {
    name: input.frontmatter.name.trim(),
    description: input.frontmatter.description.trim(),
    version: input.frontmatter.version.trim() || "0.1.0",
  };
  if (input.frontmatter.tags.length > 0) {
    fmPayload.tags = input.frontmatter.tags;
  }
  for (const [k, v] of Object.entries(input.frontmatter.extra)) {
    if (!(k in fmPayload)) {
      fmPayload[k] = v;
    }
  }

  const yamlBlock = yaml
    .dump(fmPayload, {
      sortKeys: false,
      lineWidth: -1,
    })
    .trim();

  const bodyParts: string[] = [];
  if (input.preamble.trim()) {
    bodyParts.push(input.preamble.trim());
  }
  for (const section of input.sections) {
    const cleanTitle = section.title.trim();
    if (!cleanTitle) continue;
    const cleanContent = section.content.replace(/^\n+|\n+$/g, "");
    if (cleanContent) {
      bodyParts.push(`## ${cleanTitle}\n\n${cleanContent}`);
    } else {
      bodyParts.push(`## ${cleanTitle}`);
    }
  }

  const bodyText = bodyParts.join("\n\n");
  if (bodyText) {
    return `---\n${yamlBlock}\n---\n\n${bodyText}\n`;
  }
  return `---\n${yamlBlock}\n---\n`;
}
