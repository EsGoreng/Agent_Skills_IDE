"use client";

import React, { useEffect, useId, useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/textarea";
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
  const uid = useId();
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setComment("");
      setCommentError(undefined);
      setSubmitError(null);
    }
  }, [open, approval?.id]);

  if (!approval) return null;

  const submitDecision = async (decision: "approved" | "rejected") => {
    if (decision === "approved" && approval.require_comment && !comment.trim()) {
      setCommentError("This approval requires a decision comment.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onDecide(approval.id, decision, comment.trim());
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to submit decision.");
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
      maxWidthClass="sm:max-w-xl"
    >
      <div className="flex flex-col gap-4">
        <Alert>
          <ShieldCheck aria-hidden="true" />
          <AlertTitle>Approval Requested</AlertTitle>
          <AlertDescription>
            {approval.message || "Review the upstream node output before continuing execution."}
          </AlertDescription>
        </Alert>

        {approval.upstream_summary ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-upstream`}>Upstream Context / Output</FieldLabel>
            <pre
              id={`${uid}-upstream`}
              className="max-h-48 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground"
            >
              {approval.upstream_summary}
            </pre>
          </Field>
        ) : null}

        <Field data-invalid={Boolean(commentError)}>
          <FieldLabel htmlFor={`${uid}-comment`}>
            Decision Comment {approval.require_comment ? "(Required)" : "(Optional)"}
          </FieldLabel>
          <Textarea
            id={`${uid}-comment`}
            rows={3}
            value={comment}
            aria-invalid={Boolean(commentError)}
            onChange={(e) => {
              setComment(e.target.value);
              if (commentError) setCommentError(undefined);
            }}
            placeholder="Add review notes or rejection reason..."
          />
          {commentError ? <FieldError>{commentError}</FieldError> : null}
        </Field>

        {submitError ? (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="destructive"
            disabled={submitting}
            onClick={() => void submitDecision("rejected")}
          >
            <X data-icon="inline-start" aria-hidden="true" />
            Reject
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void submitDecision("approved")}
          >
            <Check data-icon="inline-start" aria-hidden="true" />
            {submitting ? "Submitting..." : "Approve & Resume"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
