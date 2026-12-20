// Adapted from satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281 (MIT): src/components/layout/authenticated-layout.tsx.
// No search, layout or font providers, and no sidebar_state cookie. The page
// waits for /auth/me (SessionGate, OP-433). The header shows the offline
// indicator (OP-435).
import type { ReactNode } from 'react'
import { Outlet } from '@tanstack/react-router'
import { SessionGate } from '@/session/session-gate'
import { SignOutError } from '@/session/sign-out'
import { OfflineIndicator } from '@/system/offline'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { AppSidebar } from './app-sidebar'

export function ShellLayout({ children }: { children?: ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className='flex h-12 items-center gap-4 px-4'>
          <SidebarTrigger />
          <OfflineIndicator />
        </header>
        <main className='px-4'>
          <SignOutError />
          <SessionGate>{children ?? <Outlet />}</SessionGate>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
