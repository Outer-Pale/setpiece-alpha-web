// Adapted from satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281 (MIT): src/components/layout/app-sidebar.tsx.
// No team switcher or sponsors: the organisation name, the navigation, the
// person menu and the build stamp (site-map.md, "Shell header and person menu").
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from '@/components/ui/sidebar'
import { NavGroup } from './nav-group'
import { NavUser } from './nav-user'

export function AppSidebar() {
  return (
    <Sidebar collapsible='icon'>
      <SidebarHeader>
        {/* The name from /auth/me; empty until T3-04 (OP-433) reads it. */}
        <span data-testid='org-name' className='truncate px-2 font-semibold' />
      </SidebarHeader>
      <SidebarContent>
        <NavGroup />
      </SidebarContent>
      <SidebarFooter>
        <NavUser label='Your account' />
        <p data-testid='build-stamp' className='px-2 text-xs text-muted-foreground'>
          v{__BUILD_VERSION__} · {__BUILD_COMMIT__}
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
