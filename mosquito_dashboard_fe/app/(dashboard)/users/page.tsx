"use client"

import React, { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import AddUserModal from '@/components/users/AddUserModal'
import UsersTable, { type UserRow } from '@/components/tables/UsersTable'
import { useUsers } from '@/hooks/user'
import Pagination from '@/components/Pagination'
import { resolvePage, fetchAllPages, DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { getUsers } from '@/queries/user/userQueries'

const ROLE_LABELS: Record<string, string> = { USER: 'User', ADMIN: 'Admin', SUPER_ADMIN: 'Super Admin' }
// REMOVED isn't an approval status: it lists users whose access was removed (active=false).
const STATUS_LABELS: Record<string, string> = { APPROVED: 'Approved', PENDING: 'Pending', REJECTED: 'Rejected', REMOVED: 'Access removed' }
const FIELD = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'

function UsersPage() {
  const [page, setPage] = useState(1)
  const [searchValue, setSearchValue] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [role, setRole] = useState('')
  const [approvalStatus, setApprovalStatus] = useState('')
  const [adding, setAdding] = useState(false)

  // The search hits the API, so debounce keystrokes (same as the devices page).
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchValue.trim()), 350)
    return () => clearTimeout(timer)
  }, [searchValue])

  const filters = useMemo(() => ({
    search: debouncedSearch || undefined,
    role: role || undefined,
    approval_status: approvalStatus && approvalStatus !== 'REMOVED' ? approvalStatus : undefined,
    active: approvalStatus === 'REMOVED' ? false : undefined,
  }), [debouncedSearch, role, approvalStatus])

  // Back to page 1 whenever the filters change (render-phase reset).
  const [prevFilters, setPrevFilters] = useState(filters)
  if (filters !== prevFilters) {
    setPrevFilters(filters)
    setPage(1)
  }

  const { data, isLoading } = useUsers({ page, page_size: DEFAULT_PAGE_SIZE }, filters)
  const usersPage = useMemo(() => resolvePage<UserRow>(data, page, DEFAULT_PAGE_SIZE), [data, page])

  const activeChips: { key: string; label: string; clear: () => void }[] = []
  if (searchValue.trim()) activeChips.push({ key: 'search', label: `Search: ${searchValue.trim()}`, clear: () => setSearchValue('') })
  if (role) activeChips.push({ key: 'role', label: `Role: ${ROLE_LABELS[role]}`, clear: () => setRole('') })
  if (approvalStatus) activeChips.push({ key: 'status', label: `Status: ${STATUS_LABELS[approvalStatus]}`, clear: () => setApprovalStatus('') })

  const clearAll = () => {
    setSearchValue('')
    setRole('')
    setApprovalStatus('')
  }

  const toolbar = (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center gap-2'>
        <label className='relative flex items-center w-full sm:w-[420px]'>
          <span className='sr-only'>Search users</span>
          <Search size={16} strokeWidth={1.75} className='absolute left-3 text-gray-400' aria-hidden="true" />
          <input type='search' value={searchValue} onChange={(e) => setSearchValue(e.target.value)}
            placeholder='Search by name or email…'
            className={`${FIELD} w-full pl-9 pr-3 placeholder:text-gray-400`} />
        </label>
        <div className='flex items-center gap-2 sm:ml-auto'>
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label='Filter by role' className={`${FIELD} px-3`}>
            <option value=''>All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select value={approvalStatus} onChange={(e) => setApprovalStatus(e.target.value)} aria-label='Filter by approval status' className={`${FIELD} px-3`}>
            <option value=''>All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>
      {activeChips.length > 0 && (
        <div className='flex flex-wrap items-center justify-end gap-2'>
          {activeChips.map((chip) => (
            <span key={chip.key} className='flex items-center gap-1.5 bg-primary/5 text-primary text-xs font-medium rounded-full pl-2.5 pr-1.5 py-1'>
              {chip.label}
              <button type="button" onClick={chip.clear} aria-label={`Clear ${chip.key} filter`} className='p-0.5 rounded-full hover:bg-primary/10'>
                <X size={13} strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <button type="button" onClick={clearAll} className='text-xs font-medium text-primary hover:underline px-1'>Clear all</button>
        </div>
      )}
    </div>
  )

  return (
    <div className='w-full font-raleway flex flex-col gap-6'>
      <h1 id="page-title" className="sr-only">Users</h1>
      <UsersTable
        data={usersPage.items}
        isLoading={isLoading}
        fetchAllRows={(onProgress) => fetchAllPages<UserRow>((p) => getUsers(p, filters), onProgress)}
        toolbar={toolbar}
        headerAction={
          <button type='button' onClick={() => setAdding(true)}
            className='h-8 inline-flex items-center px-3 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90'>
            Add New User
          </button>
        }
        footer={
          <Pagination
            page={usersPage.page}
            totalPages={usersPage.total_pages}
            total={usersPage.total}
            pageSize={usersPage.page_size}
            onPageChange={setPage}
            isLoading={isLoading}
          />
        }
      />
      <AddUserModal open={adding} onClose={() => setAdding(false)} />
    </div>
  )
}

export default UsersPage
