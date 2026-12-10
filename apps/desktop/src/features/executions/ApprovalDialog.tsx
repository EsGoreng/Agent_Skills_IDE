"use client";

import React, { useEffect, useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import type { ApprovalItem } from "@/types/vsp";

export function ApprovalDialog({
  approval,
  open,
  onClose,
  onDecide,
}: {
  approval: ApprovalItem | null;
  open: boolean;
  onClose: () => void;
  onDecide: (approvalId: string, decision: "approved" | "rejected", comment: string) => Promise<void>;
}) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setComment("");
      setError(null);
    }
  }, [open, approval?.id]);

  if (!approval) return null;

  const submitDecision = async (decision: "approved" | "rejected") => {
    if (decision === "approved" && approval.require_comment && !comment.trim()) {
      setError("This approval requires a decision comment.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onDecide(approval.id, decision, comment.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit decision.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Human Approval: ${approval.node_name}`}
      subtitle={`Pipeline: ${approval.pipeline_name}`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-amber-100">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Approval Requested
          </div>
          <p className="mt-1.5 leading-relaxed">
            {approval.message || "Review the upstream node output before continuing execution."}
          </p>
        </div>

        {approval.upstream_summary ? (
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-300">
              Upstream Context / Output
            </div>
            <pre className="max-h-48 overflow-auto rounded border border-[#252e3f] bg-[#0b0e14] p-3 font-mono text-[11px] text-slate-200">
              {approval.upstream_summary}
            </pre>
          </div>
        ) : null}

        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">
            Decision Comment {approval.require_comment ? "(Required)" : "(Optional)"}
          </label>
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Add review notes or rejection reason..."
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] p-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitDecision("rejected")}
            className="flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Reject
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitDecision("approved")}
            className="flex items-center gap-1.5 rounded bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {submitting ? "Submitting..." : "Approve & Resume"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
