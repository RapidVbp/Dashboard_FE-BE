import { apiFetch } from "@/api/base";
import type { Paginated } from "@/lib/pagination";

// Feedback button + the admin list. See mosquito_dashboard_be/app/feedback.

export const FEEDBACK_TYPES = ["PROBLEM", "SUGGESTION", "QUESTION", "OTHER"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const TYPE_LABELS: Record<FeedbackType, string> = {
  PROBLEM: "Problem", SUGGESTION: "Suggestion", QUESTION: "Question", OTHER: "Other",
};
export const MESSAGE_MIN = 5;
export const MESSAGE_MAX = 2000;

export type Feedback = {
  id: number;
  created_at: string;
  type: FeedbackType;
  message: string;
  page: string | null;
};

export type FeedbackAdmin = Feedback & {
  sender_user_id: number | null;
  /** null = the sender's account was deleted */
  sender_name: string | null;
  sender_email: string | null;
  cluster_id: number | null;
};

export type FeedbackFilters = { type?: FeedbackType; search?: string };

export async function getFeedback(page: number, pageSize = 20, filters?: FeedbackFilters): Promise<Paginated<FeedbackAdmin>> {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (filters?.type) params.set("type", filters.type);
  if (filters?.search) params.set("search", filters.search);
  return apiFetch(`/feedback?${params.toString()}`);
}
