import { type LucideIcon } from 'lucide-react'
import { type ReactNode } from 'react'
import { t } from '+ui/i18n'

export interface TabProps {
    label: string
    icon?: LucideIcon
    isActive?: boolean
    children: ReactNode
}

export const Tab = ({ children, label }: TabProps) => <>{children}</>
