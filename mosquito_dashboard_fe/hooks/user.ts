import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query"
import { getUsers, getUserById, type GetUsersFilters } from "@/queries/user/userQueries"
import { createUser, type CreateUserPayload, updateUser, type UpdateUserPayload, removeUserAccess, sendPasswordReset } from "@/actions/userMutation"
import type { PaginationParams } from "@/lib/pagination"

export const useUsers = (pagination?: PaginationParams, filters?: GetUsersFilters) => {
    return useQuery({
        queryKey: ["users", pagination ?? null, filters ?? null],
        queryFn: () => getUsers(pagination, filters),
        placeholderData: keepPreviousData,
    })
}

export const useCreateUser = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "User added", message: "They can sign in with the details you set." } },
        mutationFn: (data: CreateUserPayload) => createUser(data),
        onSuccess: (result) => {
            if (result.success) {
                queryClient.invalidateQueries({ queryKey: ["users"] })
            }
        },
    })
}

export const useUser = (userId: number | string) => {
    return useQuery({
        queryKey: ["user", String(userId)],
        queryFn: () => getUserById(userId),
        enabled: !!userId,
    })
}

export const useUpdateUser = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "User updated", message: "Your changes have been saved." } },
        mutationFn: ({ userId, data }: { userId: number | string, data: UpdateUserPayload }) => updateUser(userId, data),
        onSuccess: (result, { userId }) => {
            if (result.success) {
                queryClient.invalidateQueries({ queryKey: ["users"] })
                queryClient.invalidateQueries({ queryKey: ["user", String(userId)] })
            }
        },
    })
}

export const useRemoveUserAccess = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Access removed", message: "They've been signed out and can no longer sign in." } },
        mutationFn: (userId: number) => removeUserAccess(userId),
        onSuccess: (result) => {
            if (result.success) queryClient.invalidateQueries({ queryKey: ["users"] })
        },
    })
}

export const useRestoreUserAccess = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Access restored", message: "They can sign in again. Old API keys stay revoked." } },
        mutationFn: (userId: number) => updateUser(userId, { is_active: true }),
        onSuccess: (result) => {
            if (result.success) queryClient.invalidateQueries({ queryKey: ["users"] })
        },
    })
}

export const useSendPasswordReset = () =>
    useMutation({
        meta: { toast: (data) => ({ title: "Reset link sent", message: (data as { message?: string }).message }) },
        mutationFn: (userId: number) => sendPasswordReset(userId),
    })
