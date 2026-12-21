import { type ActorType } from '+game/types'

import { ActorIcon } from './ActorIcon'

const thumbnails = import.meta.env.BASE_URL
    ? import.meta.glob<string>('/src/assets/actor-thumbnails/*.png', {
          eager: true,
          import: 'default',
          query: '?url',
      })
    : {}

export function ActorThumbnail({ type }: { type: ActorType }) {
    const image = thumbnails[`/src/assets/actor-thumbnails/${type}.png`]
    return (
        <span className="grid h-14 w-[76px] max-w-full shrink-0 place-items-center rounded-sm bg-gradient-to-b from-game-gold/20 to-black/20">
            {image ? (
                <img
                    className="block h-full w-full object-contain"
                    src={image}
                    alt=""
                    decoding="async"
                />
            ) : (
                <ActorIcon type={type} />
            )}
        </span>
    )
}
