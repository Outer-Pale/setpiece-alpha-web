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
import { useMe } from '@/api'
import { words } from '@/messages/words'
import { NavGroup } from './nav-group'
import { NavUser } from './nav-user'

export function AppSidebar() {
  // Empty while /auth/me is pending (screens.md, Shell: Loading); a null
  // organisation shows nothing, a null name falls back to the email.
  const me = useMe().data
  return (
    // A navigation landmark, so axe's `region` rule finds the sidebar's
    // content inside one (OP-458).
    <Sidebar collapsible='icon' role='navigation'>
      <SidebarHeader>
        {me?.organisation && (
          <span data-testid='org-name' className='truncate px-2 font-semibold'>
            {me.organisation}
          </span>
        )}
      </SidebarHeader>
      <SidebarContent>
        <NavGroup />
      </SidebarContent>
      <SidebarFooter>
        {me && <NavUser label={me.name ?? me.email ?? words['shell.account']} />}
        <p data-testid='build-stamp' className='px-2 text-xs text-muted-foreground'>
          v{__BUILD_VERSION__} · {__BUILD_COMMIT__}
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
