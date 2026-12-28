import type { ReactNode } from 'react'
import { t } from '+ui/i18n'

interface ButtonProps {
    label: string
    'aria-label'?: string
    icon?: ReactNode
    onClick: () => void
    submit?: boolean
    className?: string
}

export const Button = ({
    label,
    icon,
    onClick,
    submit,
    className = '',
    'aria-label': ariaLabel,
    ...props
}: ButtonProps) => (
    <button
        className={`game-button ${className}`}
        onClick={onClick}
        type={submit ? 'submit' : 'button'}
        {...props}
        aria-label={ariaLabel ? t(ariaLabel) : undefined}
    >
        {icon}
        {t(label)}
    </button>
)
