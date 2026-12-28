import { ActorType } from '+game/types'

import { HumanRenderer } from './HumanRenderer'

export class HeroRenderer extends HumanRenderer {
    public override actorType: ActorType = ActorType.Hero
}
