"use client";

import React, { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import type { VspFlowEdge, VspFlowNode } from "@/features/pipeline/pipeline-utils";
import { validateTimeoutSeconds } from "@/lib/form-validation";
import type { ProviderInfo, SkillSummary } from "@/types/vsp";

const UNSET_SELECT = "__none__";

interface NodeInspectorPanelProps {
  selectedNode: VspFlowNode | null;
  selectedEdge: VspFlowEdge | null;
  allNodes: VspFlowNode[];
  skills: SkillSummary[];
  providers: ProviderInfo[];
  onUpdateNode: (nodeId: string, updater: (node: VspFlowNode) => VspFlowNode) => void;
  onUpdateEdge: (edgeId: string, mapping: Record<string, string>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
}

export function NodeInspectorPanel({
  selectedNode,
  selectedEdge,
  allNodes,
  skills,
  providers,
  onUpdateNode,
  onUpdateEdge,
  onDeleteNode,
  onDeleteEdge,
}: NodeInspectorPanelProps) {
  const uid = useId();
  const [newMapTarget, setNewMapTarget] = useState("");
  const [newMapSource, setNewMapSource] = useState("text");
  const [mapError, setMapError] = useState<string | undefined>(undefined);

  if (selectedEdge) {
    const mapping = selectedEdge.data?.mapping ?? {};
    const entries = Object.entries(mapping);

    const addMapping = () => {
      if (!newMapTarget.trim()) {
        setMapError("Target field key is required.");
        return;
      }
      setMapError(undefined);
      onUpdateEdge(selectedEdge.id, {
        ...mapping,
        [newMapTarget.trim()]: newMapSource.trim() || "text",
      });
      setNewMapTarget("");
    };

    const removeMapping = (key: string) => {
      const next = { ...mapping };
      delete next[key];
      onUpdateEdge(selectedEdge.id, next);
    };

    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-foreground">Edge Connection</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Delete edge"
            onClick={() => onDeleteEdge(selectedEdge.id)}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col gap-1 rounded-md border border-border bg-background p-2.5 font-mono text-xs text-muted-foreground">
          <div>From handle: {selectedEdge.sourceHandle ?? "output"}</div>
          <div>To handle: {selectedEdge.targetHandle ?? "input"}</div>
        </div>

        <Separator />

        <div className="flex flex-col gap-2.5">
          <span className="text-xs font-medium text-foreground">Output Data Mapping</span>
          {entries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No explicit field mappings. Upstream output passes through directly.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {entries.map(([targetKey, sourceField]) => (
                <li
                  key={targetKey}
                  className="flex items-center justify-between rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs"
                >
                  <span className="truncate text-foreground">
                    {targetKey} &larr; {sourceField}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove mapping ${targetKey}`}
                    onClick={() => removeMapping(targetKey)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <Field data-invalid={Boolean(mapError)}>
            <FieldLabel htmlFor={`${uid}-map-target`} className="text-xs">
              Add Field Mapping
            </FieldLabel>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                id={`${uid}-map-target`}
                value={newMapTarget}
                aria-invalid={Boolean(mapError)}
                onChange={(e) => {
                  setNewMapTarget(e.target.value);
                  if (mapError) setMapError(undefined);
                }}
                placeholder="target field"
                className="h-7 font-mono text-xs"
              />
              <Input
                aria-label="Source output field"
                list={`${uid}-map-sources`}
                value={newMapSource}
                onChange={(e) => setNewMapSource(e.target.value)}
                placeholder="text / nodes.id.text"
                className="h-7 font-mono text-xs"
              />
              <datalist id={`${uid}-map-sources`}>
                <option value="text" />
                <option value="json" />
                <option value="summary" />
                <option value="shared" />
                <option value="artifacts" />
                <option value="exit_code" />
                <option value="stdout" />
                <option value="result" />
                <option value="*" />
              </datalist>
            </div>
            {mapError ? <FieldError>{mapError}</FieldError> : null}
          </Field>

          <Button type="button" variant="outline" size="sm" onClick={addMapping}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Add Mapping
          </Button>
        </div>
      </div>
    );
  }

  if (!selectedNode) {
    return (
      <p className="text-xs text-muted-foreground">
        Select a node or edge on the canvas to configure its skill, provider, timeout, retry, or
        data mapping.
      </p>
    );
  }

  const d = selectedNode.data;
  const cfg = d.config ?? {};
  const groupNodes = allNodes.filter((n) => n.data.nodeType === "group" && n.id !== selectedNode.id);
  const timeoutVal = Number(cfg.timeout_seconds ?? 120);
  const timeoutError = validateTimeoutSeconds(timeoutVal);
  const retryVal = Number(cfg.retry_count ?? 0);
  const retryInvalid = !Number.isInteger(retryVal) || retryVal < 0 || retryVal > 10;
  const nameInvalid = !d.label.trim();

  const patchConfig = (patch: Record<string, unknown>) => {
    onUpdateNode(selectedNode.id, (node) => ({
      ...node,
      data: {
        ...node.data,
        config: { ...(node.data.config ?? {}), ...patch },
      },
    }));
  };

  return (
    <div className="flex flex-col gap-4 text-xs">
      <div className="flex items-center justify-between">
        <Badge variant="outline" className="font-mono text-xs">
          {d.nodeType}
        </Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Delete node"
          onClick={() => onDeleteNode(selectedNode.id)}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>

      <FieldGroup className="gap-3.5">
        <Field data-invalid={nameInvalid}>
          <FieldLabel htmlFor={`${uid}-node-name`} className="text-xs">
            Node Name
          </FieldLabel>
          <Input
            id={`${uid}-node-name`}
            value={d.label}
            aria-invalid={nameInvalid}
            onChange={(e) =>
              onUpdateNode(selectedNode.id, (n) => ({
                ...n,
                data: { ...n.data, label: e.target.value },
              }))
            }
            className="h-8 text-xs"
          />
          {nameInvalid ? <FieldError>Node name is required.</FieldError> : null}
        </Field>

        {d.nodeType === "skill" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-skill`} className="text-xs">
              Skill
            </FieldLabel>
            <Select
              value={d.skillId ?? UNSET_SELECT}
              onValueChange={(value) =>
                onUpdateNode(selectedNode.id, (n) => ({
                  ...n,
                  data: { ...n.data, skillId: value === UNSET_SELECT ? null : value },
                }))
              }
            >
              <SelectTrigger id={`${uid}-skill`} size="sm" className="w-full text-xs">
                <SelectValue placeholder="Select skill..." />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={UNSET_SELECT}>Select skill...</SelectItem>
                  {skills.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} ({s.slug})
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        ) : null}

        {d.nodeType === "skill" || d.nodeType === "agent" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-provider`} className="text-xs">
              CLI Provider
            </FieldLabel>
            <Select
              value={d.providerId ?? UNSET_SELECT}
              onValueChange={(value) =>
                onUpdateNode(selectedNode.id, (n) => ({
                  ...n,
                  data: { ...n.data, providerId: value === UNSET_SELECT ? null : value },
                }))
              }
            >
              <SelectTrigger id={`${uid}-provider`} size="sm" className="w-full text-xs">
                <SelectValue placeholder="Select provider..." />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={UNSET_SELECT}>Select provider...</SelectItem>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id} disabled={!p.enabled}>
                      {p.name}{" "}
                      {!p.enabled ? "(disabled)" : p.status.installed ? "" : "(not detected)"}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        ) : null}

        {d.nodeType === "prompt" ? (
          <Field data-invalid={!String(cfg.prompt ?? "").trim()}>
            <FieldLabel htmlFor={`${uid}-static-prompt`} className="text-xs">
              Prompt Text
            </FieldLabel>
            <Textarea
              id={`${uid}-static-prompt`}
              rows={5}
              value={String(cfg.prompt ?? "")}
              aria-invalid={!String(cfg.prompt ?? "").trim()}
              onChange={(e) => patchConfig({ prompt: e.target.value })}
              placeholder="Write the input text or template (supports {{text}} / {{key}})..."
              className="text-xs"
            />
            {!String(cfg.prompt ?? "").trim() ? (
              <FieldError>Prompt text is required.</FieldError>
            ) : (
              <FieldDescription className="text-xs">
                Emits text downstream without invoking a CLI provider.
              </FieldDescription>
            )}
          </Field>
        ) : null}

        {d.nodeType === "agent" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-prompt`} className="text-xs">
              Agent Prompt
            </FieldLabel>
            <Textarea
              id={`${uid}-prompt`}
              rows={4}
              value={String(cfg.prompt ?? "")}
              onChange={(e) => patchConfig({ prompt: e.target.value })}
              placeholder="Write instructions directly on this agent node..."
              className="text-xs"
            />
          </Field>
        ) : null}

        {d.nodeType === "script" ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${uid}-script-path`} className="text-xs">
                Script Path (inside scripts/)
              </FieldLabel>
              <Input
                id={`${uid}-script-path`}
                value={String(cfg.script_path ?? "")}
                onChange={(e) => patchConfig({ script_path: e.target.value })}
                placeholder="scripts/format.py"
                className="h-8 font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-interp`} className="text-xs">
                Interpreter
              </FieldLabel>
              <Select
                value={String(cfg.interpreter ?? "python")}
                onValueChange={(value) => patchConfig({ interpreter: value })}
              >
                <SelectTrigger id={`${uid}-interp`} size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="python">python</SelectItem>
                    <SelectItem value="node">node</SelectItem>
                    <SelectItem value="bash">bash</SelectItem>
                    <SelectItem value="powershell">powershell</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </>
        ) : null}

        {d.nodeType === "approval" ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${uid}-approval-msg`} className="text-xs">
                Approval Prompt Message
              </FieldLabel>
              <Textarea
                id={`${uid}-approval-msg`}
                rows={3}
                value={String(cfg.message ?? "")}
                onChange={(e) => patchConfig({ message: e.target.value })}
                className="text-xs"
              />
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id={`${uid}-req-comment`}
                checked={Boolean(cfg.require_comment)}
                onCheckedChange={(checked) => patchConfig({ require_comment: checked === true })}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${uid}-req-comment`} className="text-xs font-normal">
                  Require decision comment
                </FieldLabel>
              </FieldContent>
            </Field>
          </>
        ) : null}

        {d.nodeType === "condition" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-expr`} className="text-xs">
              Branch Expression
            </FieldLabel>
            <Input
              id={`${uid}-expr`}
              value={String(cfg.expression ?? "")}
              onChange={(e) => patchConfig({ expression: e.target.value })}
              placeholder="input.exit_code == 0"
              className="h-8 font-mono text-xs"
            />
          </Field>
        ) : null}

        {d.nodeType === "skill" || d.nodeType === "agent" ? (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <Field>
                <FieldLabel htmlFor={`${uid}-ctx-mode`} className="text-xs">
                  Context Mode
                </FieldLabel>
                <Select
                  value={String(cfg.context_mode ?? "compact")}
                  onValueChange={(value) => patchConfig({ context_mode: value })}
                >
                  <SelectTrigger id={`${uid}-ctx-mode`} size="sm" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="compact">compact (Token Saver)</SelectItem>
                      <SelectItem value="mapped">mapped (Mappings Only)</SelectItem>
                      <SelectItem value="full">full (All Context)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor={`${uid}-out-fmt`} className="text-xs">
                  Output Format
                </FieldLabel>
                <Select
                  value={String(cfg.output_format ?? "text")}
                  onValueChange={(value) => patchConfig({ output_format: value })}
                >
                  <SelectTrigger id={`${uid}-out-fmt`} size="sm" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="text">text</SelectItem>
                      <SelectItem value="json">json (Structured)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor={`${uid}-resume-node`} className="text-xs">
                Resume CLI Session From
              </FieldLabel>
              <Select
                value={String(cfg.resume_from_node_id ?? UNSET_SELECT)}
                onValueChange={(value) =>
                  patchConfig({ resume_from_node_id: value === UNSET_SELECT ? "" : value })
                }
              >
                <SelectTrigger id={`${uid}-resume-node`} size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={UNSET_SELECT}>Fresh Session (Recommended)</SelectItem>
                    {allNodes
                      .filter(
                        (n) =>
                          n.id !== selectedNode.id &&
                          (n.data.nodeType === "skill" || n.data.nodeType === "agent"),
                      )
                      .map((n) => (
                        <SelectItem key={n.id} value={n.id}>
                          {n.data.label}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </>
        ) : null}

        {d.nodeType === "foreach" ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${uid}-items-path`} className="text-xs">
                Items Path (in input)
              </FieldLabel>
              <Input
                id={`${uid}-items-path`}
                value={String(cfg.items_path ?? "json.items")}
                onChange={(e) => patchConfig({ items_path: e.target.value })}
                placeholder="json.clips or items"
                className="h-8 font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-max-par`} className="text-xs">
                Max Parallel Items
              </FieldLabel>
              <Input
                id={`${uid}-max-par`}
                type="number"
                min={1}
                max={16}
                value={Number(cfg.max_parallel ?? 2)}
                onChange={(e) => patchConfig({ max_parallel: Number(e.target.value) })}
                className="h-8 text-xs"
              />
            </Field>
          </>
        ) : null}

        {d.nodeType === "loop" ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${uid}-max-iter`} className="text-xs">
                Max Iterations (1-50)
              </FieldLabel>
              <Input
                id={`${uid}-max-iter`}
                type="number"
                min={1}
                max={50}
                value={Number(cfg.max_iterations ?? 3)}
                onChange={(e) => patchConfig({ max_iterations: Number(e.target.value) })}
                className="h-8 text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-until-expr`} className="text-xs">
                Stop Condition (optional)
              </FieldLabel>
              <Input
                id={`${uid}-until-expr`}
                value={String(cfg.until_expression ?? "")}
                onChange={(e) => patchConfig({ until_expression: e.target.value })}
                placeholder="input.json.passed == true"
                className="h-8 font-mono text-xs"
              />
            </Field>
          </>
        ) : null}

        {d.nodeType === "merge" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-merge`} className="text-xs">
              Merge Strategy
            </FieldLabel>
            <Select
              value={String(cfg.strategy ?? "wait_all")}
              onValueChange={(value) => patchConfig({ strategy: value })}
            >
              <SelectTrigger id={`${uid}-merge`} size="sm" className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="wait_all">wait_all (Wait all active branches)</SelectItem>
                  <SelectItem value="wait_any">wait_any (Proceed on first branch)</SelectItem>
                  <SelectItem value="combine_json">combine_json (Aggregate JSON payloads)</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        ) : null}

        {d.nodeType !== "group" &&
        d.nodeType !== "approval" &&
        d.nodeType !== "foreach" &&
        d.nodeType !== "loop" ? (
          <Field orientation="horizontal">
            <Checkbox
              id={`${uid}-cache-enabled`}
              checked={Boolean(cfg.cache_enabled)}
              onCheckedChange={(checked) => patchConfig({ cache_enabled: checked === true })}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${uid}-cache-enabled`} className="text-xs font-normal">
                Enable Step Cache (skip when inputs match)
              </FieldLabel>
            </FieldContent>
          </Field>
        ) : null}

        {d.nodeType !== "group" &&
        d.nodeType !== "approval" &&
        d.nodeType !== "merge" &&
        d.nodeType !== "foreach" &&
        d.nodeType !== "loop" &&
        d.nodeType !== "prompt" ? (
          <>
            <Separator />
            <div className="grid grid-cols-2 gap-2.5">
              <Field data-invalid={Boolean(timeoutError)}>
                <FieldLabel htmlFor={`${uid}-timeout`} className="text-xs">
                  Timeout (s)
                </FieldLabel>
                <Input
                  id={`${uid}-timeout`}
                  type="number"
                  min={5}
                  max={3600}
                  value={timeoutVal}
                  aria-invalid={Boolean(timeoutError)}
                  onChange={(e) => patchConfig({ timeout_seconds: Number(e.target.value) })}
                  className="h-8 text-xs"
                />
                {timeoutError ? <FieldError>{timeoutError}</FieldError> : null}
              </Field>

              <Field data-invalid={retryInvalid}>
                <FieldLabel htmlFor={`${uid}-retries`} className="text-xs">
                  Retries
                </FieldLabel>
                <Input
                  id={`${uid}-retries`}
                  type="number"
                  min={0}
                  max={10}
                  value={retryVal}
                  aria-invalid={retryInvalid}
                  onChange={(e) => patchConfig({ retry_count: Number(e.target.value) })}
                  className="h-8 text-xs"
                />
                {retryInvalid ? <FieldError>0 to 10</FieldError> : null}
              </Field>
            </div>

            <Field orientation="horizontal">
              <Checkbox
                id={`${uid}-continue`}
                checked={Boolean(cfg.continue_on_error)}
                onCheckedChange={(checked) =>
                  patchConfig({ continue_on_error: checked === true })
                }
              />
              <FieldContent>
                <FieldLabel htmlFor={`${uid}-continue`} className="text-xs font-normal">
                  Continue branch on error
                </FieldLabel>
              </FieldContent>
            </Field>
          </>
        ) : null}

        {d.nodeType !== "group" && groupNodes.length > 0 ? (
          <>
            <Separator />
            <Field>
              <FieldLabel htmlFor={`${uid}-group`} className="text-xs">
                Node Group
              </FieldLabel>
              <Select
                value={selectedNode.parentId ?? UNSET_SELECT}
                onValueChange={(value) => {
                  const groupId = value === UNSET_SELECT ? undefined : value;
                  onUpdateNode(selectedNode.id, (n) => ({
                    ...n,
                    parentId: groupId,
                    extent: groupId ? "parent" : undefined,
                    position: groupId ? { x: 24, y: 40 } : n.position,
                  }));
                }}
              >
                <SelectTrigger id={`${uid}-group`} size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={UNSET_SELECT}>None (Ungrouped)</SelectItem>
                    {groupNodes.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.data.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </>
        ) : null}
      </FieldGroup>
    </div>
  );
}
