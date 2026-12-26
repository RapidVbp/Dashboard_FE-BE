import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { getFeedback, type FeedbackFilters } from "@/queries/feedback/feedbackQueries"
import { submitFeedback, type SubmitFeedbackPayload } from "@/actions/feedbackMutation"

const KEY = ["feedback"]

export const useFeedbackList = (page: number, filters?: FeedbackFilters) =>
  useQuery({
    queryKey: [...KEY, "list", page, filters ?? null],
    queryFn: () => getFeedback(page, 20, filters),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  })

export const useSubmitFeedback = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: SubmitFeedbackPayload) => submitFeedback(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}
