"use client";

import React from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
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
  const locked = model.parseStatus !== "ok";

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
        <div className="max-w-md rounded-lg border border-amber-500/40 bg-amber-500/10 p-5 text-sm text-amber-200">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Visual Editor Paused to Prevent Data Loss
          </div>
          <p className="mt-2 text-xs leading-relaxed text-amber-100/90">
            {model.parseError ??
              "The raw Markdown document could not be safely parsed into structured frontmatter."}
          </p>
          <p className="mt-2 text-xs text-amber-200/80">
            Your raw Markdown text is preserved untouched. Fix the frontmatter syntax in Markdown
            Editor to resume structured visual editing.
          </p>
          <button
            type="button"
            onClick={onSwitchToMarkdown}
            className="mt-4 rounded bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300"
          >
            Fix in Markdown Editor
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-3xl space-y-6">
        <section className="rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Frontmatter Metadata
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">Skill Name</label>
              <input
                type="text"
                value={model.frontmatter.name}
                onChange={(e) => updateFrontmatter({ name: e.target.value })}
                placeholder="Code Reviewer"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Version</label>
              <input
                type="text"
                value={model.frontmatter.version}
                onChange={(e) => updateFrontmatter({ version: e.target.value })}
                placeholder="0.1.0"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
            <textarea
              rows={2}
              value={model.frontmatter.description}
              onChange={(e) => updateFrontmatter({ description: e.target.value })}
              placeholder="When and why an agent should invoke this skill"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="mt-3">
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tags <span className="text-slate-500">(comma-separated)</span>
            </label>
            <input
              type="text"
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
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </section>

        {model.preamble.trim() ? (
          <section className="rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Introduction (Before First Heading)
            </label>
            <textarea
              rows={3}
              value={model.preamble}
              onChange={(e) =>
                onChangeStructured({
                  frontmatter: model.frontmatter,
                  preamble: e.target.value,
                  sections: model.sections,
                })
              }
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Instruction Sections
            </h3>
            <button
              type="button"
              onClick={addSection}
              className="flex items-center gap-1.5 rounded border border-[#344158] bg-[#171d28] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1f2736]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Section
            </button>
          </div>

          {model.sections.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#252e3f] p-5 text-center text-xs text-slate-400">
              No structured sections yet. Click <strong>Add Section</strong> to build{" "}
              <code>##</code> instruction blocks.
            </div>
          ) : (
            model.sections.map((section, idx) => (
              <div
                key={section.id}
                className="rounded-lg border border-[#252e3f] bg-[#11161f] p-3.5"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">##</span>
                  <input
                    type="text"
                    value={section.title}
                    onChange={(e) => updateSection(idx, { title: e.target.value })}
                    placeholder="Section Title"
                    className="flex-1 rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1 text-xs font-semibold text-slate-100 focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => moveSection(idx, -1)}
                    disabled={idx === 0}
                    title="Move up"
                    className="rounded p-1 text-slate-400 hover:bg-[#1d2534] hover:text-slate-100 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSection(idx, 1)}
                    disabled={idx === model.sections.length - 1}
                    title="Move down"
                    className="rounded p-1 text-slate-400 hover:bg-[#1d2534] hover:text-slate-100 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSection(idx)}
                    title="Remove section"
                    className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={section.content}
                  onChange={(e) => updateSection(idx, { content: e.target.value })}
                  placeholder="Write Markdown instructions for this section..."
                  className="mt-2.5 w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
