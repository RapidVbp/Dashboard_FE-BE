'use client'
import { Eye, LogIn, Menu } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import logo from '../../public/images/logo.png'
import name from '../../public/images/name.png'
import React from 'react'
import NotificationBell from '@/components/notifications/NotificationBell'
import GlobalSearch from '@/components/layout/GlobalSearch'
import AccountMenu from '@/components/layout/AccountMenu'
import { useUiStore } from '@/store/uiStore'
import { useAuthStore } from '@/store/authStore'

function Navbar() {
  const openSidebar = useUiStore((state) => state.openSidebar)
  const isSidebarOpen = useUiStore((state) => state.isSidebarOpen)
  const isGuest = useAuthStore((state) => state.isGuest)

  return (
    <header inert={isSidebarOpen} className='w-full h-16 flex items-center font-raleway z-30 flex-row justify-between px-4 fixed top-0 left-0 right-0 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] lg:pl-0'>

        <div className='flex items-center gap-2 min-w-0 flex-1'>
            {/* Hamburger — mobile only */}
            <button
              id="open-menu-button"
              onClick={openSidebar}
              aria-label="Open menu"
              className='p-2.5 rounded-md text-gray-600 hover:bg-gray-100 lg:hidden shrink-0'
            >
              <Menu size={22} />
            </button>
            {/* Logo — same width as the sidebar below it, so search lines up with the page content. */}
            <Link href='/' aria-label='RAPiD-VBP home' className='flex items-center gap-2.5 shrink-0 px-1 lg:px-7 lg:w-[250px]'>
              <Image src={logo} alt='' width={28} height={24} className='h-auto' priority />
              <span className='hidden sm:flex flex-col gap-0.5'>
                <Image src={name} alt='' width={104} height={15} className='h-auto' priority />
                <span className='text-[10px] leading-none text-gray-500 whitespace-nowrap'>Public Health Intelligence</span>
              </span>
            </Link>
            <GlobalSearch />

        </div>

        {/* Notifications need an account — guests get a badge + sign-in instead. */}
        {isGuest ? (
          <div className='flex items-center gap-3 shrink-0'>
            <span className='hidden sm:flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-semibold'>
              <Eye size={13} />
              Guest Mode
            </span>
            <Link
              href='/login'
              className='flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary/90 transition-colors'
            >
              <LogIn size={14} />
              Sign In
            </Link>
          </div>
        ) : (
          <div className='flex items-center shrink-0'>
            <NotificationBell />
            <span aria-hidden='true' className='h-8 w-px bg-gray-200 mr-3 sm:mr-4' />
            <AccountMenu />
          </div>
        )}

    </header>
  )
}

export default Navbar
