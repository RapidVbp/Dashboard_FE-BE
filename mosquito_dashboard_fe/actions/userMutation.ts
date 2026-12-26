import { apiFetch } from "@/api/base"

export type UserRoleValue = "USER" | "ADMIN" | "SUPER_ADMIN"

export type CreateUserPayload = {
  first_name: string
  last_name: string
  email: string
  password: string
  role: UserRoleValue
  cluster_id?: number
}

export type CreateUserResult =
  | { success: true; id: number }
  | { success: false; error: string }

export async function createUser(data: CreateUserPayload): Promise<CreateUserResult> {
  try {
    // Reuses the existing registration endpoint, which accepts role + cluster_id.
    const res = await apiFetch("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    })
    return { success: true, id: res.id }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create user. Please try again."
    return { success: false, error: message }
  }
}

export type UpdateUserPayload = {
  first_name?: string
  last_name?: string
  email?: string
  role?: UserRoleValue
  cluster_id?: number | null
  is_active?: boolean
}

export type UpdateUserResult =
  | { success: true }
  | { success: false; error: string }

export async function updateUser(userId: number | string, data: UpdateUserPayload): Promise<UpdateUserResult> {
  try {
    await apiFetch(`/auth/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    })
    return { success: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update user. Please try again."
    return { success: false, error: message }
  }
}

/** "Delete": removes the user's access (sign-in, sessions, API keys) but keeps
 * the account so records they entered stay attributed. Restore via updateUser({ is_active: true }). */
export async function removeUserAccess(userId: number | string): Promise<UpdateUserResult> {
  try {
    await apiFetch(`/auth/users/${userId}`, { method: "DELETE" })
    return { success: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to remove access. Please try again."
    return { success: false, error: message }
  }
}

/** An admin emails someone a link to the reset page; there they request a code and choose their own password. */
export async function sendPasswordReset(userId: number): Promise<{ success: true; message: string } | { success: false; error: string }> {
  try {
    const res = await apiFetch(`/auth/users/${userId}/send-password-reset`, { method: "POST" })
    return { success: true, message: res?.message ?? "Reset link sent." }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send the reset link. Please try again."
    return { success: false, error: message }
  }
}
