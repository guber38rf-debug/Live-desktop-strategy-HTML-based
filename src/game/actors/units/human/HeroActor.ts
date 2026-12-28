import { ActorType } from '+game/types'

import {
    HumanActor,
    type AdventurerClass,
    type HumanActorJSON,
} from './HumanActor'
import { items } from './equipment'

export interface HeroAttributes {
    strength: number
    agility: number
    intelligence: number
    vitality: number
}

export interface HeroActorJSON extends HumanActorJSON {
    heroAttributes?: HeroAttributes
}

const classProfiles: Record<
    AdventurerClass,
    { health: number; strength: number; agility: number; intelligence: number; vitality: number }
> = {
    fighter: { health: 150, strength: 16, agility: 10, intelligence: 8, vitality: 15 },
    rogue:   { health: 105, strength: 11, agility: 17, intelligence: 11, vitality: 10 },
    wizard:  { health: 85, strength: 7, agility: 11, intelligence: 18, vitality: 9 },
    cleric:  { health: 130, strength: 10, agility: 9, intelligence: 16, vitality: 14 },
    ranger:  { health: 115, strength: 13, agility: 16, intelligence: 12, vitality: 11 },
}

function randomOffset() {
    return Math.floor(Math.random() * 5) - 2
}

function validAttributes(value: unknown): value is HeroAttributes {
    if (!value || typeof value !== 'object') return false
    const stats = value as Record<string, unknown>
    return ['strength', 'agility', 'intelligence', 'vitality'].every(
        key => Number.isFinite(stats[key]) &&
            Number(stats[key]) >= 1 &&
            Number(stats[key]) <= 30,
    )
}

export class HeroActor extends HumanActor {
    public override type: ActorType = ActorType.Hero
    public override isAdventurer = true
    public override selectImportance = 5

    private heroAttributes?: HeroAttributes

    private ensureAttributes(): HeroAttributes {
        if (!this.heroAttributes) {
            const profile = classProfiles[this.adventurerClass ?? 'fighter']
            this.heroAttributes = {
                strength: Math.max(1, profile.strength + randomOffset()),
                agility: Math.max(1, profile.agility + randomOffset()),
                intelligence: Math.max(1, profile.intelligence + randomOffset()),
                vitality: Math.max(1, profile.vitality + randomOffset()),
            }
        }
        return this.heroAttributes
    }

    public get attributes(): HeroAttributes {
        return { ...this.ensureAttributes() }
    }

    public initializeHero() {
        const stats = this.ensureAttributes()
        const profile = classProfiles[this.adventurerClass ?? 'fighter']
        const armor = this.getEquippedItem('Armor')
        const armorHealth = armor ? items[armor].healthBonus : 0
        const oldMaxHp = this.maxHp
        const healthRatio = oldMaxHp > 0 ? this.hp / oldMaxHp : 1

        this.maxHp = Math.max(
            1,
            profile.health + (stats.vitality - 10) * 4 + armorHealth,
        )
        this.hp = Math.max(1, Math.min(this.maxHp, Math.round(this.maxHp * healthRatio)))
        this.selectImportance = 5
    }

    public override getAttackDamage(): number {
        const stats = this.ensureAttributes()
        const heroClass = this.adventurerClass ?? 'fighter'
        const primary = heroClass === 'wizard' || heroClass === 'cleric'
            ? stats.intelligence
            : heroClass === 'rogue' || heroClass === 'ranger'
                ? stats.agility
                : stats.strength

        return super.getAttackDamage() + Math.max(0, Math.floor((primary - 10) * 1.5))
    }

    public override hit(damage: number, byActor?: import('+game/core/Actor').Actor): number {
        const defense = Math.max(0, Math.floor((this.ensureAttributes().vitality - 10) / 4))
        return super.hit(Math.max(1, damage - defense), byActor)
    }

    public override toJSON(): HeroActorJSON {
        return {
            ...super.toJSON(),
            heroAttributes: this.attributes,
        }
    }

    public override fromJSON(json: HeroActorJSON) {
        super.fromJSON(json)
        this.type = ActorType.Hero
        this.isAdventurer = true
        this.profession = undefined
        this.selectImportance = 5

        const savedAttributes: unknown = json.heroAttributes
        const hadSavedAttributes = validAttributes(savedAttributes)
        this.heroAttributes = hadSavedAttributes
            ? { ...savedAttributes }
            : undefined

        if (!hadSavedAttributes) this.initializeHero()
    }
}
