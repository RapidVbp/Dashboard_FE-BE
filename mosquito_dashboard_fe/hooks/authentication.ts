"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { getCurrentUser, getSecuritySettings } from "@/queries/authentication/authenticationQueries"
import { loginUser, type LoginResult, registerUser, type RegisterFormData, updateResearcherRequestStatus, requestPasswordReset, verifyPasswordResetOtp, resetPassword, verifyTwoFactor, type Verify2faResult, setTwoFactor, updateProfile, changePassword, setSecuritySettings } from "@/actions/authentication/authenticationMutation"
import { useAuthStore } from "@/store/authStore"

export const useCurrentUser = () => {
  // Guests have no account — never call /auth/me for them (it would 401).
  const isGuest = useAuthStore((s) => s.isGuest)
  return useQuery({
    queryKey: ["currentUser"],
    queryFn: getCurrentUser,
    enabled: !isGuest,
  })
}

export const useLogin = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { email: string; password: string }) => loginUser(data),
    onSuccess: (data: LoginResult) => {
      if (data.success) { 
        useAuthStore.getState().setAuth(data.access_token,data.refresh_token,data.user_id)
        queryClient.invalidateQueries({ queryKey: ["currentUser"] })
      }
    },
  })
}

export const useVerifyTwoFactor = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { two_factor_token: string; code: string }) => verifyTwoFactor(data),
    onSuccess: (data: Verify2faResult) => {
      if (data.success) {
        useAuthStore.getState().setAuth(data.access_token, data.refresh_token, data.user_id)
        queryClient.invalidateQueries({ queryKey: ["currentUser"] })
      }
    },
  })
}

export const useSetTwoFactor = () => {
  const queryClient = useQueryClient()
  return useMutation({
      meta: { toast: { title: "Two-factor settings saved" } },
    mutationFn: (data: { enabled: boolean; current_password: string }) => setTwoFactor(data),
    onSuccess: (data) => {
      if (data.success) queryClient.invalidateQueries({ queryKey: ["currentUser"] })
    },
  })
}

export const useSignup = () => {
  return useMutation({
    mutationFn: (data: RegisterFormData) => registerUser(data),
  })
}

export const useRequestPasswordReset = () => {
  return useMutation({
    mutationFn: (email: string) => requestPasswordReset(email),
  })
}

export const useVerifyPasswordResetOtp = () => {
  return useMutation({
    mutationFn: ({ email, otp }: { email: string; otp: string }) => verifyPasswordResetOtp(email, otp),
  })
}

export const useResetPassword = () => {
  return useMutation({
    mutationFn: ({ email, otp, new_password }: { email: string; otp: string; new_password: string }) =>
      resetPassword(email, otp, new_password),
  })
}

export const useUpdateResearcherStatus = () => {
  const queryClient = useQueryClient()
  return useMutation({
      meta: { toast: { title: "Researcher status updated" } },
    mutationFn: ({ requestId, status }: { requestId: number; status: "approved" | "declined" }) =>
      updateResearcherRequestStatus(requestId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["researcherRequests"] })
    },
  })
}
export const useUpdateProfile = () => {
  const queryClient = useQueryClient()
  return useMutation({
      meta: { toast: { title: "Profile updated", message: "Your details have been saved." } },
    mutationFn: (data: { first_name?: string; last_name?: string }) => updateProfile(data),
    onSuccess: (data) => {
      if (data.success) queryClient.invalidateQueries({ queryKey: ["currentUser"] })
    },
  })
}

export const useChangePassword = () => {
  return useMutation({
      meta: { toast: { title: "Password changed", message: "Use your new password next time you sign in." } },
    mutationFn: (data: { current_password: string; new_password: string }) => changePassword(data),
  })
}

export const useSecuritySettings = () => {
  const isGuest = useAuthStore((s) => s.isGuest)
  return useQuery({
    queryKey: ["security-settings"],
    queryFn: getSecuritySettings,
    enabled: !isGuest,
  })
}

export const useSetSecuritySettings = () => {
  const queryClient = useQueryClient()
  return useMutation({
      meta: { toast: { title: "Security settings saved" } },
    mutationFn: (data: { two_factor_login_enabled: boolean }) => setSecuritySettings(data),
    onSuccess: (data) => {
      if (data.success) queryClient.invalidateQueries({ queryKey: ["security-settings"] })
    },
  })
}
