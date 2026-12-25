import { apiFetch } from "@/api/base";
import type { FeedbackAdmin, FeedbackMine, FeedbackStatus, FeedbackType } from "@/queries/feedback/feedbackQueries";

export type SubmitFeedbackPayload = { type: FeedbackType; message: string; page?: string };

export async function submitFeedback(data: SubmitFeedbackPayload): Promise<FeedbackMine> {
  return apiFetch("/feedback", { method: "POST", body: JSON.stringify(data) });
}

export type UpdateFeedbackPayload = {
  status: Exclude<FeedbackStatus, "NEW">;
  change_note?: string;
  change_version?: string;
};

export async function updateFeedback(id: number, data: UpdateFeedbackPayload): Promise<FeedbackAdmin> {
  return apiFetch(`/feedback/${id}`, { method: "PATCH", body: JSON.stringify(data) });
}
