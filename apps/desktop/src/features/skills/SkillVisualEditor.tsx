"use client";

import React, { useId } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import type { ParsedSkillModel } from "@/lib/skill-document";
import type { SkillFrontmatter, SkillSection } from "@/types/vsp";

interface SkillVisualEditorProps {
  model: ParsedSkillModel;
  onChangeStructured: (next: {
    frontmatter: SkillFrontmatter;
    preamble: string;
    sections: SkillSection[];
  }) => void;
  onSwitchToMarkdown: () => void;
}

export function SkillVisualEditor({
  model,
  onChangeStructured,
  onSwitchToMarkdown,
}: SkillVisualEditorProps) {
  const uid = useId();
  const locked = model.parseStatus !== "ok";
  const nameInvalid = !model.frontmatter.name.trim();
  const versionInvalid = !model.frontmatter.version.trim();

  const updateFrontmatter = (patch: Partial<SkillFrontmatter>) => {
    onChangeStructured({
      frontmatter: { ...model.frontmatter, ...patch },
      preamble: model.preamble,
      sections: model.sections,
    });
  };

  const updateSection = (index: number, patch: Partial<SkillSection>) => {
    const next = model.sections.map((sec, i) => (i === index ? { ...sec, ...patch } : sec));
    onChangeStructured({
      frontmatter: model.frontmatter,
      preamble: model.preamble,
      sections: next,
    });
  };

  const addSection = () => {
    const next: SkillSection[] = [
      ...model.sections,
      {
        id: `sec-${Date.now()}`,
        title: "New Section",
        content: "",
      },
    ];
    onChangeStructured({
      frontmatter: model.frontmatter,
      preamble: model.preamble,
      sections: next,
    });
  };

  const removeSection = (index: number) => {
    const next = model.sections.filter((_, i) => i !== index);
    onChangeStructured({
      frontmatter: model.frontmatter,
      preamble: model.preamble,
      sections: next,
    });
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= model.sections.length) return;
    const next = [...model.sections];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChangeStructured({
      frontmatter: model.frontmatter,
      preamble: model.preamble,
      sections: next,
    });
  };

  if (locked) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6">
        <div className="flex max-w-md flex-col gap-4">
          <Alert>
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>Visual Editor Paused to Prevent Data Loss</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <p>
                {model.parseError ??
                  "The raw Markdown document could not be safely parsed into structured frontmatter."}
              </p>
              <p>
                Your raw Markdown text is preserved untouched. Fix the frontmatter syntax in
                Markdown Editor to resume structured visual editing.
              </p>
            </AlertDescription>
          </Alert>
          <div>
            <Button type="button" onClick={onSwitchToMarkdown}>
              Fix in Markdown Editor
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-7">
        <section className="flex flex-col gap-4">
          <h3 className="text-sm font-medium text-foreground">Frontmatter Metadata</h3>
          <FieldGroup className="gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field data-invalid={nameInvalid} className="sm:col-span-2">
                <FieldLabel htmlFor={`${uid}-name`}>Skill Name</FieldLabel>
                <Input
                  id={`${uid}-name`}
                  value={model.frontmatter.name}
                  aria-invalid={nameInvalid}
                  onChange={(e) => updateFrontmatter({ name: e.target.value })}
                  placeholder="Code Reviewer"
                />
                {nameInvalid ? <FieldError>Skill name is required.</FieldError> : null}
              </Field>

              <Field data-invalid={versionInvalid}>
                <FieldLabel htmlFor={`${uid}-version`}>Version</FieldLabel>
                <Input
                  id={`${uid}-version`}
                  value={model.frontmatter.version}
                  aria-invalid={versionInvalid}
                  onChange={(e) => updateFrontmatter({ version: e.target.value })}
                  placeholder="0.1.0"
                  className="font-mono text-xs"
                />
                {versionInvalid ? <FieldError>Version is required.</FieldError> : null}
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor={`${uid}-desc`}>Description</FieldLabel>
              <Textarea
                id={`${uid}-desc`}
                rows={2}
                value={model.frontmatter.description}
                onChange={(e) => updateFrontmatter({ description: e.target.value })}
                placeholder="When and why an agent should invoke this skill"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-tags`}>Tags</FieldLabel>
              <Input
                id={`${uid}-tags`}
                value={model.frontmatter.tags.join(", ")}
                onChange={(e) =>
                  updateFrontmatter({
                    tags: e.target.value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="engineering, review"
                className="text-xs"
              />
              <FieldDescription className="text-xs">Comma-separated tags.</FieldDescription>
            </Field>
          </FieldGroup>
        </section>

        {model.preamble.trim() ? (
          <>
            <Separator />
            <Field>
              <FieldLabel htmlFor={`${uid}-preamble`}>
                Introduction (Before First Heading)
              </FieldLabel>
              <Textarea
                id={`${uid}-preamble`}
                rows={3}
                value={model.preamble}
                onChange={(e) =>
                  onChangeStructured({
                    frontmatter: model.frontmatter,
                    preamble: e.target.value,
                    sections: model.sections,
                  })
                }
                className="font-mono text-xs leading-relaxed"
              />
            </Field>
          </>
        ) : null}

        <Separator />

        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-foreground">Instruction Sections</h3>
            <Button type="button" variant="outline" size="sm" onClick={addSection}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              Add Section
            </Button>
          </div>

          {model.sections.length === 0 ? (
            <Empty className="border border-dashed border-border py-8">
              <EmptyHeader>
                <EmptyTitle className="text-sm">No structured sections yet</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Add a section to build structured <code>##</code> Markdown instruction blocks.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" size="sm" onClick={addSection}>
                  <Plus data-icon="inline-start" aria-hidden="true" />
                  Add Section
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="flex flex-col gap-4">
              {model.sections.map((section, idx) => (
                <div
                  key={section.id}
                  className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">##</span>
                    <Input
                      aria-label={`Section ${idx + 1} title`}
                      value={section.title}
                      onChange={(e) => updateSection(idx, { title: e.target.value })}
                      placeholder="Section Title"
                      className="font-medium"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => moveSection(idx, -1)}
                      disabled={idx === 0}
                      aria-label={`Move ${section.title || "section"} up`}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => moveSection(idx, 1)}
                      disabled={idx === model.sections.length - 1}
                      aria-label={`Move ${section.title || "section"} down`}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeSection(idx)}
                      aria-label={`Remove ${section.title || "section"}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                  <Textarea
                    rows={5}
                    aria-label={`Section ${idx + 1} content`}
                    value={section.content}
                    onChange={(e) => updateSection(idx, { content: e.target.value })}
                    placeholder="Write Markdown instructions for this section..."
                    className="font-mono text-xs leading-relaxed"
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
