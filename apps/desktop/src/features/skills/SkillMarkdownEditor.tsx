"use client";

import React from "react";
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";

interface SkillMarkdownEditorProps {
  value: string;
  onChange: (nextRaw: string) => void;
}

export function SkillMarkdownEditor({ value, onChange }: SkillMarkdownEditorProps) {
  return (
    <div className="h-full w-full overflow-hidden bg-background">
      <CodeMirror
        value={value}
        height="100%"
        theme={oneDark}
        extensions={[markdown()]}
        onChange={(nextValue) => onChange(nextValue)}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: true,
          autocompletion: false,
        }}
        className="h-full text-[13px]"
      />
    </div>
  );
}
