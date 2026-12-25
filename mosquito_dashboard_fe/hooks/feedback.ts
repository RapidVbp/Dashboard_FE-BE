import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { getChangeLog, getFeedback, getMyFeedback, type FeedbackFilters } from "@/queries/feedback/feedbackQueries"
import {
  submitFeedback, updateFeedback, type SubmitFeedbackPayload, type UpdateFeedbackPayload,
} from "@/actions/feedbackMutation"

const KEY = ["feedback"]

export const useMyFeedback = () =>
  useQuery({ queryKey: [...KEY, "mine"], queryFn: getMyFeedback, refetchOnWindowFocus: true })

export const useChangeLog = (page: number) =>
  useQuery({
    queryKey: [...KEY, "changelog", page],
    queryFn: () => getChangeLog(page),
    placeholderData: keepPreviousData,
  })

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

export const useUpdateFeedback = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...data }: UpdateFeedbackPayload & { id: number }) => updateFeedback(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}
