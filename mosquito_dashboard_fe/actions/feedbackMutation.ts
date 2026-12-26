import { apiFetch } from "@/api/base";
import type { Feedback, FeedbackType } from "@/queries/feedback/feedbackQueries";

export type SubmitFeedbackPayload = { type: FeedbackType; message: string; page?: string };

export async function submitFeedback(data: SubmitFeedbackPayload): Promise<Feedback> {
  return apiFetch("/feedback", { method: "POST", body: JSON.stringify(data) });
}
