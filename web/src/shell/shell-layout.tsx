// Adapted from satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281 (MIT): src/components/layout/authenticated-layout.tsx.
// No search, layout or font providers, and no sidebar_state cookie. The page
// waits for /auth/me (SessionGate, OP-433). The header shows the offline
// indicator (OP-435). The skip link is the first Tab stop and moves focus to
// the page, past the sidebar (OP-458). A person in no organisation gets a page
// in place of the shell (plan 1.8).
import type { ReactNode } from 'react'
import { Outlet } from '@tanstack/react-router'
import { AccountNotSetUp } from '@/session/account-not-set-up'
import { SessionGate } from '@/session/session-gate'
import { useNoOrganization } from '@/session/sign-in'
import { SignOutError } from '@/session/sign-out'
import { OfflineIndicator } from '@/system/offline'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { words } from '@/messages/words'
import { AppSidebar } from './app-sidebar'

export function ShellLayout({ children }: { children?: ReactNode }) {
  const noOrganization = useNoOrganization()
  if (noOrganization) return <AccountNotSetUp error={noOrganization} />
  return (
    <SidebarProvider>
      <a
        href='#main'
        onClick={(event) => {
          // Focus without a hash change, which the router would treat as a navigation.
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className='sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring'
      >
        {words['shell.skip']}
      </a>
      <AppSidebar />
      <SidebarInset>
        <header className='flex min-h-12 items-center gap-4 px-4 py-2'>
          <SidebarTrigger />
          <OfflineIndicator />
        </header>
        <main id='main' tabIndex={-1} className='px-4 outline-none'>
          <SignOutError />
          <SessionGate>{children ?? <Outlet />}</SessionGate>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
