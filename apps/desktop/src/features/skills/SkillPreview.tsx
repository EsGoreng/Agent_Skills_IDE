"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { ParsedSkillModel } from "@/lib/skill-document";

export function SkillPreview({ model }: { model: ParsedSkillModel }) {
  return (
    <div className="h-full overflow-y-auto bg-background p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg font-semibold text-foreground">
              {model.frontmatter.name || "Untitled Skill"}
            </h1>
            <Badge variant="outline" className="font-mono text-xs">
              v{model.frontmatter.version || "0.1.0"}
            </Badge>
          </div>
          {model.frontmatter.description ? (
            <p className="text-sm text-muted-foreground">{model.frontmatter.description}</p>
          ) : (
            <p className="text-xs italic text-muted-foreground">No description provided.</p>
          )}
          {model.frontmatter.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {model.frontmatter.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="font-mono text-xs">
                  #{tag}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <Separator />

        <article className="vsp-markdown">
          {model.body ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{model.body}</ReactMarkdown>
          ) : (
            <p className="text-xs italic text-muted-foreground">
              No Markdown instruction content yet.
            </p>
          )}
        </article>
      </div>
    </div>
  );
}
