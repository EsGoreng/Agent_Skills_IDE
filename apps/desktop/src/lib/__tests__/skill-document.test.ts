import { describe, expect, it } from "vitest";
import { parseSkillMarkdown, serializeSkillDocument } from "@/lib/skill-document";

describe("skill-document single source of truth", () => {
  it("performs round-trip serialization without losing metadata or sections", () => {
    const raw = serializeSkillDocument({
      frontmatter: {
        name: "Code Reviewer",
        description: "Checks pull requests for bugs.",
        version: "1.2.0",
        tags: ["review", "quality"],
        extra: { author: "vsp-team" },
      },
      preamble: "Intro note",
      sections: [
        { id: "s1", title: "Role", content: "You are a senior reviewer." },
        { id: "s2", title: "Instructions", content: "1. Read the diff.\n2. List risks." },
      ],
    });

    const parsed = parseSkillMarkdown(raw);
    expect(parsed.parseStatus).toBe("ok");
    expect(parsed.validation.valid).toBe(true);
    expect(parsed.frontmatter.name).toBe("Code Reviewer");
    expect(parsed.frontmatter.version).toBe("1.2.0");
    expect(parsed.frontmatter.tags).toEqual(["review", "quality"]);
    expect(parsed.frontmatter.extra).toEqual({ author: "vsp-team" });
    expect(parsed.preamble).toBe("Intro note");
    expect(parsed.sections.map((s) => s.title)).toEqual(["Role", "Instructions"]);
  });

  it("preserves raw markdown without data loss when YAML frontmatter is broken", () => {
    const broken = "---\nname: [unclosed\ndescription: oops\n---\n\n## Role\nKeep me intact.\n";
    const parsed = parseSkillMarkdown(broken);

    expect(parsed.parseStatus).toBe("invalid_frontmatter");
    expect(parsed.rawMarkdown).toBe(broken);
    expect(parsed.validation.valid).toBe(false);
    expect(parsed.sections).toHaveLength(1);
    expect(parsed.sections[0].content).toBe("Keep me intact.");
  });
});
