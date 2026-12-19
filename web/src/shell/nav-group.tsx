// Adapted from satnaing/shadcn-admin@de00d9aecf83d50a2aba9770fdf25c4811b39281 (MIT): src/components/layout/nav-group.tsx.
// Flat list only: a live link, or a product slot shown as "Coming later" (site-map.md).
import { Link, useLocation } from '@tanstack/react-router'
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { nav } from './nav'

export function NavGroup() {
  const { setOpenMobile } = useSidebar()
  const pathname = useLocation({ select: (location) => location.pathname })
  return (
    <SidebarGroup>
      <SidebarMenu>
        {nav.map((item) => (
          <SidebarMenuItem key={item.title}>
            {item.to ? (
              <SidebarMenuButton
                asChild
                isActive={pathname === item.to || pathname.startsWith(item.to + '/')}
              >
                <Link to={item.to} onClick={() => setOpenMobile(false)}>
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            ) : (
              <SidebarMenuButton aria-disabled='true'>
                <span>{item.title}</span>
                <span className='ms-auto text-xs'>Coming later</span>
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
