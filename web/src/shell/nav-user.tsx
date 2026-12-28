// Adapted from satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281 (MIT): src/components/layout/nav-user.tsx.
// The person menu from site-map.md: My profile, Organisation settings for an admin (plan 3.8), then Sign out (OP-433).
import { Link } from '@tanstack/react-router'
import { ChevronsUpDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { useIsAdmin } from '@/api'
import { peopleWords } from '@/messages/people-words'
import { words } from '@/messages/words'
import { useSignOutAndLeave } from '@/session/sign-out'

export function NavUser({ label }: { label: string }) {
  const { isMobile } = useSidebar()
  const signOut = useSignOutAndLeave()
  const isAdmin = useIsAdmin()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size='lg'
              className='data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground'
            >
              <span data-testid='person-name' className='truncate font-semibold'>
                {label}
              </span>
              <ChevronsUpDown className='ms-auto size-4' />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className='w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg'
            side={isMobile ? 'bottom' : 'right'}
            align='end'
            sideOffset={4}
          >
            <DropdownMenuItem asChild>
              <Link to='/me'>{words['menu.profile']}</Link>
            </DropdownMenuItem>
            {isAdmin && (
              <DropdownMenuItem asChild>
                <Link to='/organisation/people'>{peopleWords['org.menu']}</Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={signOut.isPending} onSelect={() => signOut.mutate()}>
              {words['action.sign-out']}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
