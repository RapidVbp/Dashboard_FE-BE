'use client'
import React from 'react'
import { usePathname } from 'next/navigation'
import logo from '../../public/images/logo.png'
import name from '../../public/images/name.png'
import Image from 'next/image'
import profile from '../../public/images/profile.png'
import {
  Activity, House, Map, ChartNoAxesCombined, Satellite,
  UserRoundPlus, ChevronDown, ChevronRight,
  Columns3, EllipsisVertical, FileBarChart, Gauge, KeyRound, LogIn, LogOut, MessageSquare, Settings, User, X
} from 'lucide-react'
import Link from 'next/link'
import { useCurrentUser } from '@/hooks/authentication'
import { useRole } from '@/hooks/useRole'
import { useUiStore } from '@/store/uiStore'
import { useRouter } from 'next/navigation'
import { flushSync } from 'react-dom'
import LogoutModal from '@/components/auth/LogoutModal'
import FeedbackButton from '@/components/feedback/FeedbackButton'

interface SubItem {
  label: string;
  href: string;
  roles?: Array<'SUPER_ADMIN' | 'ADMIN' | 'USER'>;
}

interface NavItem {
  label: string;
  icon: React.ReactNode;
  href: string;
  subItems?: SubItem[];
  // Which roles may see this item. Omitted = every authenticated user.
  roles?: Array<'SUPER_ADMIN' | 'ADMIN' | 'USER'>;
  // Also visible in anonymous guest mode. Guests see ONLY these items.
  guest?: boolean;
}

export const navItems: NavItem[] = [
  {
    label: 'Home',
    icon: <House size={19} />,
    href: '/',
    guest: true,
  },
  {
    label: 'Map',
    icon: <Map size={19} />,
    href: '/map',
  },
  {
    label: 'Data',
    icon: <ChartNoAxesCombined size={19} />,
    href: '/historical-data',
    guest: true,
    subItems: [
      { label: 'Historical Data', href: '/historical-data' },
      { label: 'Data Quality', href: '/data-quality', roles: ['SUPER_ADMIN', 'ADMIN'] },
      { label: 'Import Data', href: '/imports', roles: ['SUPER_ADMIN', 'ADMIN'] },
    ],
  },
  {
    label: 'Devices',
    icon: <Satellite size={19} />,
    href: '/devices',
    guest: true,
  },
  {
    label: 'Model Analytics',
    icon: <Gauge size={19} />,
    href: '/model-performance',
    subItems: [
      { label: 'Model Performance', href: '/model-performance' },
      { label: 'Trap Counts', href: '/trap-counts' },
    ],
  },
  {
    // Weekly/monthly surveillance report. Every signed-in role; guests never see it.
    label: 'Reports',
    icon: <FileBarChart size={19} />,
    href: '/reports',
  },
  {
    // Communities side by side (GET /dashboard/sites). Signed-in users.
    label: 'Compare sites',
    icon: <Columns3 size={19} />,
    href: '/site-comparison',
  },
  {
    label: 'Administration',
    icon: <UserRoundPlus size={19} />,
    href: '/users',
    roles: ['SUPER_ADMIN', 'ADMIN'],
    subItems: [
      { label: 'Users', href: '/users' },
      { label: 'Device Clusters', href: '/device-clusters', roles: ['SUPER_ADMIN'] },
    ],
  },
  {
    // Grouped so operational-observability pages don't each cost a sidebar
    // row. Unlike Approvals, the parent href is a REAL route, so the item
    // highlights correctly when active.
    label: 'System',
    icon: <Activity size={19} />,
    href: '/system-health',
    roles: ['SUPER_ADMIN'],
    subItems: [
      { label: 'System Health', href: '/system-health' },
      { label: 'Audit Logs', href: '/audit-logs' },
    ],
  },
  {
    // Every signed-in member: the public change log + their own submissions.
    // Admins also triage (scoped to their cluster server-side).
    label: 'Feedback',
    icon: <MessageSquare size={19} />,
    href: '/feedback',
    subItems: [
      { label: 'You said, we did', href: '/feedback' },
      { label: 'Triage', href: '/feedback/manage', roles: ['SUPER_ADMIN', 'ADMIN'] },
    ],
  },
  {
    // No roles array: every authenticated user may hold API keys (and it
    // renders without waiting for /auth/me). Guests never see it.
    label: 'API Access',
    icon: <KeyRound size={19} />,
    href: '/apis',
  },
  {
    // Notification preferences + (for super admins) the system alert
    // thresholds. Account identity/password live on /profile instead.
    label: 'Settings',
    icon: <Settings size={19} />,
    href: '/settings',
  },
]

type AnyRole = ReturnType<typeof useRole>['role']

// Shared with the navbar search so it never offers a page the user can't open.
export function canSee(item: { roles?: NavItem['roles']; guest?: boolean }, role: AnyRole, isGuest: boolean) {
  if (isGuest) return item.guest === true
  return !item.roles || (role !== undefined && role !== 'GUEST' && item.roles.includes(role))
}

function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const { data: user, isLoading } = useCurrentUser()
  const { role, isGuest } = useRole()
  // Guests see only the explicitly guest-enabled items. Authenticated users
  // see an item if it has no role restriction or includes their role; until
  // the role is known, restricted items stay hidden (avoids a flash).
  const visibleNavItems = navItems.filter((item) => canSee(item, role, isGuest))
  const isSidebarOpen = useUiStore((state) => state.isSidebarOpen)
  const closeSidebar = useUiStore((state) => state.closeSidebar)
  const [openDropdown, setOpenDropdown] = React.useState<string | null>(null)
  const [isAccountMenuOpen, setIsAccountMenuOpen] = React.useState(false)
  const accountButtonRef = React.useRef<HTMLButtonElement>(null)
  const closeMenuRef = React.useRef<HTMLButtonElement>(null)

  // Mobile drawer: move focus into it on open, and back to the navbar's
  // menu button when the user dismisses it (not on route-change closes).
  React.useEffect(() => {
    if (isSidebarOpen) closeMenuRef.current?.focus()
  }, [isSidebarOpen])
  const dismissDrawer = () => {
    // Commit the close first: the navbar is inert while the drawer is open,
    // and an inert button can't take focus.
    flushSync(closeSidebar)
    document.getElementById('open-menu-button')?.focus()
  }

  const displayName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(' ') || 'User'
    : ''
  const initials = user
    ? [user.first_name?.[0], user.last_name?.[0]].filter(Boolean).join('').toUpperCase() || '?'
    : '--'

  const toggleDropdown = (label: string) => {
    setOpenDropdown(openDropdown === label ? null : label)
  }

  const [confirmLogout, setConfirmLogout] = React.useState(false)
  const handleLogout = () => {
    setIsAccountMenuOpen(false)
    setConfirmLogout(true)
  }

  React.useEffect(() => {
    // Open dropdown if a subitem is active
    navItems.forEach(item => {
      if (item.subItems?.some(sub => pathname === sub.href || pathname.startsWith(sub.href))) {
        setOpenDropdown(item.label)
      }
    })
  }, [pathname])

  // The drawer makes the rest of the page inert, so it must not stay "open"
  // once the window is wide enough for the always-visible sidebar (lg).
  React.useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)')
    const onChange = () => { if (desktop.matches) closeSidebar() }
    desktop.addEventListener('change', onChange)
    return () => desktop.removeEventListener('change', onChange)
  }, [closeSidebar])

  // Close the mobile drawer whenever the route changes. If it was open (the
  // user picked a link in it), the focused link is about to vanish: move focus
  // to the new page instead. rAF: <main> is inert until the close commits.
  React.useEffect(() => {
    const wasOpen = useUiStore.getState().isSidebarOpen
    closeSidebar()
    if (wasOpen) {
      requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }))
    }
  }, [pathname, closeSidebar])

  return (
    <>
      {/* Mobile overlay */}
      <div
        aria-hidden="true"
        onClick={dismissDrawer}
        className={`fixed inset-0 z-40 bg-black/40 lg:hidden transition-opacity duration-300
          ${isSidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />
    {/* Closed on mobile: invisible, so Tab and screen readers skip it. Visibility
        transitions only on close (stays visible while sliding out); on open it
        flips at once, or focus() into the drawer is ignored. */}
    <div className={`w-[250px] h-dvh fixed top-0 left-0 z-50 font-raleway flex flex-col shadow-2xl overflow-hidden lg:top-16 lg:h-[calc(100dvh-4rem)] [--focus-ring:#fff] [--focus-offset:-2px]
      duration-300 ease-in-out lg:translate-x-0
      ${isSidebarOpen ? 'translate-x-0 transition-[translate]' : '-translate-x-full max-lg:invisible transition-[translate,visibility]'}`}
      onKeyDown={(e) => { if (e.key === 'Escape' && isSidebarOpen) dismissDrawer() }}>
      {/* Gradient base */}
      <div
        className="absolute inset-0 z-0"
        style={{
          background: 'linear-gradient(135deg, #1a4a80 0%, #1565C0 50%, #2196F3 100%)',
        }}
      />
      {/* Pattern overlay */}
      <div
        className="absolute inset-0 z-1 bg-repeat opacity-65"
        style={{
          backgroundImage: "url('/images/sidebarpattern.png')",
          backgroundRepeat: 'repeat',
          backgroundSize: '250px auto',
          backgroundBlendMode: 'overlay',
          backgroundPosition: 'center',
        }}
      />
      <div className="relative z-10 flex flex-1 min-h-0 flex-col">

        <div className='flex bg-primary/30 flex-row items-center px-7 gap-3 py-5 lg:hidden'>
            <Image src={logo} alt='' className='invert brightness-0 h-auto' width={30} height={24} />
            <span className='flex flex-col gap-1'>
              <Image src={name} alt='RAPiD-VBP' className='invert brightness-0 h-auto' width={120} height={17} />
              <span className='text-[10px] leading-none text-white/80 whitespace-nowrap'>Public Health Intelligence</span>
            </span>
            <button
              ref={closeMenuRef}
              onClick={dismissDrawer}
              aria-label="Close menu"
              className='ml-auto p-2.5 rounded-md text-white/80 hover:bg-white/10 lg:hidden'
            >
              <X size={20} />
            </button>
        </div>
      {/* Nav Items */}
      <nav aria-label="Main" className="flex-1 min-h-0 pt-5 overflow-y-auto">
        {visibleNavItems.map((item) => {
          const hasSubItems = item.subItems && item.subItems.length > 0
          const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href))
          const isDropdownOpen = openDropdown === item.label

          return (
            <div key={item.label}>
              {hasSubItems ? (
                <button
                  onClick={() => toggleDropdown(item.label)}
                  aria-expanded={isDropdownOpen}
                  aria-controls={`submenu-${item.href}`}
                  className={`flex items-center gap-4 w-full px-7 py-3 transition-all duration-300 border-l-[3px] group
                    ${isActive || isDropdownOpen
                      ? 'text-white font-medium border-secondary'
                      : 'text-white/90 font-normal border-transparent hover:text-white'
                    }`}
                >
                  <span className={isActive || isDropdownOpen ? 'opacity-100' : 'opacity-50'}>
                    {item.icon}
                  </span>
                  <span className="flex-1 text-sm text-left">{item.label}</span>
                  {isDropdownOpen ? <ChevronDown size={14} className="opacity-50" /> : <ChevronRight size={14} className="opacity-50" />}
                </button>
              ) : (
                <Link 
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-4 w-full px-7 py-3.5 my-1 text-left transition-all duration-300 border-l-[3px]
                    ${isActive
                      ? 'text-white font-medium text-base border-secondary'
                      : 'text-white/90 font-normal text-sm border-transparent hover:text-white'
                    }`}
                >
                  <span className={isActive ? 'opacity-100' : 'opacity-50'}>
                    {item.icon}
                  </span>
                  {item.label}
                </Link>
              )}

              {/* Sub items */}
              {hasSubItems && (
                <div id={`submenu-${item.href}`} inert={!isDropdownOpen} className={`overflow-hidden transition-all duration-300 ease-in-out ${isDropdownOpen ? 'max-h-60 opacity-100' : 'max-h-0 opacity-0'}`}>
                  {item.subItems?.filter((sub) => {
                    if (!sub.roles) return true
                    if (isGuest) return false
                    return role !== undefined && role !== 'GUEST' && sub.roles.includes(role)
                  }).map((sub) => {
                    const isSubActive = pathname === sub.href || pathname.startsWith(`${sub.href}/`)
                    return (
                      <Link
                        key={sub.label}
                        href={sub.href}
                        aria-current={isSubActive ? 'page' : undefined}
                        className={`flex items-center gap-4 w-full pl-16 pr-7 py-2 my-0.5 transition-all duration-300 text-sm
                          ${isSubActive
                            ? 'text-white font-medium bg-white/10'
                            : 'text-white/90 hover:text-white hover:bg-white/5'}`}
                      >
                        {sub.label}
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </nav>


      {!isGuest && (
        <div className="px-6 pb-3 pt-2">
          <FeedbackButton className="flex w-full min-h-10 items-center justify-center gap-2 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-2 text-sm font-semibold text-white transition-colors" />
        </div>
      )}

      {/* Divider */}
      <div className="mx-6 h-px bg-white/10" />

      {/* User Profile Section — replaced by a sign-in prompt for guests */}
      {isGuest ? (
        <div className="flex items-center justify-between w-full gap-3 px-6 py-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-white/20 flex items-center justify-center text-white font-bold text-sm shrink-0">
              G
            </div>
            <div className="min-w-0">
              <p className="text-white font-semibold text-sm leading-tight">Guest</p>
              <p className="text-white/90 text-xs mt-0.5">Read-only access</p>
            </div>
          </div>
          <button
            onClick={() => router.push('/login')}
            className="flex items-center gap-1.5 rounded-md bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-semibold text-white transition-colors shrink-0"
          >
            <LogIn size={14} />
            Sign In
          </button>
        </div>
      ) : (
      <div
        className="relative flex flex-row items-center justify-center w-full px-5"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && isAccountMenuOpen) {
            e.stopPropagation() // close only the flyout, not the mobile drawer too
            setIsAccountMenuOpen(false)
            accountButtonRef.current?.focus()
          }
        }}
      >
        {/* Account Flyout Menu */}
        {isAccountMenuOpen && (
          <>
            {/* Overlay */}
            <div 
              aria-hidden="true"
              className="fixed inset-0 z-40 bg-black/5" 
              onClick={() => setIsAccountMenuOpen(false)}
            />
            {/* Menu */}
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-4 w-[210px] [--focus-ring:#1565C0] bg-white rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.3)] border border-gray-100 overflow-hidden z-50 animate-in fade-in slide-in-from-bottom-2 duration-200">
              <div className="p-3 flex flex-col gap-1.5">
                <Link
                  href="/profile"
                  onClick={() => setIsAccountMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-lg transition-colors"
                >
                  <User size={16} className="text-gray-400" />
                  Profile Settings
                </Link>
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors w-full text-left"
                >
                  <LogOut size={16} />
                  Logout
                </button>
              </div>
            </div>
          </>
        )}

        <div className="flex items-center w-full gap-3 px-6 py-5">
          <Image
            src={profile}
            alt={displayName || 'Profile'}
            className="w-11 h-11 rounded-full object-cover border-2 border-white/25 shrink-0 bg-white/10"
            onError={(e) => {
              const img = e.target as HTMLImageElement
              img.style.display = 'none'
              const fallback = img.nextSibling as HTMLElement | null
              if (fallback) fallback.style.display = 'flex'
            }}
          />
          <div className="hidden w-11 h-11 rounded-full bg-white/20 items-center justify-center text-white font-bold text-sm shrink-0">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            {isLoading ? (
              <div className="space-y-1">
                <div className="h-4 w-20 bg-white/20 rounded animate-pulse" />
                <div className="h-3 w-24 bg-white/10 rounded animate-pulse" />
              </div>
            ) : (
              <>
                <p className="text-white font-semibold text-sm leading-tight truncate">{displayName || 'User'}</p>
                <p className="text-white/90 text-xs mt-0.5 truncate">{user?.email ?? '—'}</p>
              </>
            )}
          </div>
        </div>

        <LogoutModal open={confirmLogout} onClose={() => setConfirmLogout(false)} />

        <button 
          ref={accountButtonRef}
          onClick={() => setIsAccountMenuOpen(!isAccountMenuOpen)}
          aria-label="Account menu"
          aria-expanded={isAccountMenuOpen}
          className="flex items-center justify-center p-2 hover:bg-white/10 rounded-full transition-colors mr-2 h-10 w-10 shrink-0"
        >
          <EllipsisVertical strokeWidth={1.5} size={20} className="text-white shrink-0" />
        </button>
      </div>
      )}
    </div>
  </div>
  </>
)

}

export default Sidebar