import { Button } from '+ui/components/base/Button'
import { t } from '+ui/i18n'

import { Copy } from 'lucide-react'
import { useState } from 'react'

export function TerrainSeed({ seed }: { seed?: number }) {
    const [status, setStatus] = useState('')

    if (seed === undefined) return <div className="p-4">Сид генерации рельефа недоступен</div>

    const copySeed = async () => {
        try {
            await navigator.clipboard.writeText(String(seed))
            setStatus('Скопировано')
        } catch {
            setStatus('Не удалось скопировать. Выделите сид и скопируйте его вручную.')
        }
    }

    return (
        <div className="p-4">
            <div className="flex flex-wrap items-center gap-2">
                <span>Сид карты</span>
                <code>{seed}</code>
                <Button
                    label="Копировать сид"
                    icon={<Copy size={14} aria-hidden="true" />}
                    onClick={copySeed}
                />
            </div>
            <span role="status">{status}</span>
        </div>
    )
}
