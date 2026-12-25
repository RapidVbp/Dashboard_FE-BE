import { apiFetch } from "@/api/base";
import type { Paginated } from "@/lib/pagination";

// Feedback button + "You said, we did". See mosquito_dashboard_be/app/feedback.

export const FEEDBACK_TYPES = ["PROBLEM", "SUGGESTION", "QUESTION", "OTHER"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];
export const FEEDBACK_STATUSES = ["NEW", "ACKNOWLEDGED", "CHANGED", "WONT_CHANGE", "DUPLICATE"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const TYPE_LABELS: Record<FeedbackType, string> = {
  PROBLEM: "Problem", SUGGESTION: "Suggestion", QUESTION: "Question", OTHER: "Other",
};
export const STATUS_LABELS: Record<FeedbackStatus, string> = {
  NEW: "New", ACKNOWLEDGED: "Acknowledged", CHANGED: "Changed",
  WONT_CHANGE: "Won't change", DUPLICATE: "Duplicate",
};
export const MESSAGE_MIN = 5;
export const MESSAGE_MAX = 2000;
export const NOTE_MIN = 5;
export const NOTE_MAX = 500;

export type FeedbackMine = {
  id: number;
  created_at: string;
  type: FeedbackType;
  message: string;
  page: string | null;
  status: FeedbackStatus;
  status_updated_at: string | null;
  change_note: string | null;
  change_version: string | null;
  changed_at: string | null;
};

export type FeedbackAdmin = FeedbackMine & {
  sender_user_id: number | null;
  /** null = the sender's account was deleted */
  sender_name: string | null;
  sender_email: string | null;
  cluster_id: number | null;
};

export type ChangeLogEntry = {
  type: FeedbackType;
  change_note: string;
  change_version: string | null;
  changed_at: string;
};

export type FeedbackFilters = { status?: FeedbackStatus; type?: FeedbackType };

export async function getMyFeedback(): Promise<FeedbackMine[]> {
  return apiFetch("/feedback/mine");
}

export async function getChangeLog(page: number, pageSize = 20): Promise<Paginated<ChangeLogEntry>> {
  return apiFetch(`/feedback/changelog?page=${page}&page_size=${pageSize}`);
}

export async function getFeedback(page: number, pageSize = 20, filters?: FeedbackFilters): Promise<Paginated<FeedbackAdmin>> {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (filters?.status) params.set("status", filters.status);
  if (filters?.type) params.set("type", filters.type);
  return apiFetch(`/feedback?${params.toString()}`);
}
