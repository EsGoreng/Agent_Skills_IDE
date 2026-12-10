"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ParsedSkillModel } from "@/lib/skill-document";

export function SkillPreview({ model }: { model: ParsedSkillModel }) {
  return (
    <div className="h-full overflow-y-auto bg-[#0e131b] p-6">
      <div className="mx-auto max-w-3xl">
        <div className="rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg font-semibold text-slate-100">
              {model.frontmatter.name || "Untitled Skill"}
            </h1>
            <span className="rounded border border-[#344158] bg-[#171d28] px-2 py-0.5 font-mono text-xs text-sky-300">
              v{model.frontmatter.version || "0.1.0"}
            </span>
          </div>
          {model.frontmatter.description ? (
            <p className="mt-1.5 text-sm text-slate-300">{model.frontmatter.description}</p>
          ) : (
            <p className="mt-1.5 text-xs italic text-slate-500">No description provided.</p>
          )}
          {model.frontmatter.tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {model.frontmatter.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-[#171d28] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                >
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <article className="vsp-markdown mt-5">
          {model.body ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{model.body}</ReactMarkdown>
          ) : (
            <p className="text-xs italic text-slate-500">No Markdown instruction content yet.</p>
          )}
        </article>
      </div>
    </div>
  );
}
