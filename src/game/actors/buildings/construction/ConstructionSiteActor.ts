import { isHumanActor } from '+game/actors/helpers'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { ProfessionType } from '+game/professions/types'
import { type ActorBlueprint, ActorType } from '+game/types'

import { buildingBlueprints } from './blueprints'
import { constructionCosts, type ConstructionType, isConstructionType } from './costs'
import {
    getScaffoldLayout,
    getScaffoldStyle,
    isValidScaffoldLayout,
    type ScaffoldLayout,
} from './scaffolding'
import {
    type ConstructionStageId,
    getConstructionStage,
    getConstructionVisualState,
} from './stages'

export class ConstructionSiteActor extends BuildingActor {
    public type = ActorType.ConstructionSite
    public buildingType: ConstructionType = ActorType.House
    public deliveredWood = 0

    private scaffoldCache?: ScaffoldLayout
    private scaffoldBase?: {
        blueprint: ActorBlueprint
        seed: number
        type: ConstructionType
    }

    public setBuildingType(type: ConstructionType) {
        if (this.buildingType !== type) this.clearScaffoldCache()
        this.buildingType = type
        this.blueprint = buildingBlueprints[type]
    }

    public get constructionProgress() {
        const cost = constructionCosts[this.buildingType]
        if (!(cost > 0)) return 0
        return Math.max(0, Math.min(1, this.deliveredWood / cost))
    }

    public get stage(): ConstructionStageId {
        return getConstructionStage(this.constructionProgress)
    }

    public get visualState() {
        return getConstructionVisualState(this.constructionProgress)
    }

    public getScaffoldLayout() {
        const base = this.scaffoldBase
        if (
            this.scaffoldCache &&
            base &&
            base.blueprint === this.blueprint &&
            base.seed === this.seed &&
            base.type === this.buildingType
        ) {
            return this.scaffoldCache
        }
        const layout = getScaffoldLayout(this.buildingType, this.blueprint, this.seed)
        this.scaffoldCache = layout
        this.scaffoldBase = {
            blueprint: this.blueprint,
            seed: this.seed,
            type: this.buildingType,
        }
        return layout
    }

    private clearScaffoldCache() {
        this.scaffoldCache = undefined
        this.scaffoldBase = undefined
    }

    public get remainingWood() {
        return constructionCosts[this.buildingType] - this.deliveredWood
    }

    public isAssignedTo(builder: BuilderProfession) {
        const { actor } = builder
        return (
            actor.profession === builder &&
            actor.player === this.player &&
            !actor.isDead() &&
            builder.queue.includes(this.id)
        )
    }

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Builder}`

    public canAssignWorker(actor: Actor): actor is HumanActor {
        return (
            isHumanActor(actor) &&
            !actor.isAdventurer &&
            actor.player === this.player &&
            !actor.isDead() &&
            this.game.getActorById(this.id) === this
        )
    }

    public assign(actor: Actor) {
        if (!this.canAssignWorker(actor)) return false

        const builder =
            actor.profession instanceof BuilderProfession
                ? actor.profession
                : new BuilderProfession(this.game, actor)
        if (builder !== actor.profession) actor.setProfession(builder)
        if (!builder.queue.includes(this.id)) builder.enqueue(this.id)
        return true
    }

    public unassign() {
        for (const actor of this.game.actors.filter(isHumanActor)) {
            const builder = actor.profession
            if (builder instanceof BuilderProfession && this.isAssignedTo(builder)) {
                builder.removeSite(this.id)
            }
        }
    }

    public interact(actors: Actor[]) {
        let assigned = false
        for (const actor of actors) {
            if (this.assign(actor)) assigned = true
        }
        return assigned
    }

    public deliver(builder: BuilderProfession, amount: number) {
        if (!this.isAssignedTo(builder) || this.game.getActorById(this.id) !== this)
            return 0
        const accepted = Math.min(this.remainingWood, amount)
        if (accepted <= 0) return 0
        this.deliveredWood += accepted
        this.game.emitter.emit('constructionProgress', this)
        if (this.remainingWood === 0) this.game.completeConstruction(this)
        return accepted
    }

    public toJSON(): ConstructionSiteJSON {
        return {
            ...super.toJSON(),
            buildingType: this.buildingType,
            deliveredWood: this.deliveredWood,
            constructionStage: this.stage,
            progress: this.constructionProgress,
            scaffold: this.getScaffoldLayout(),
        }
    }

    public fromJSON(json: ConstructionSiteJSON) {
        super.fromJSON(json)
        const type = isConstructionType(json.buildingType as ActorType)
            ? json.buildingType
            : ActorType.House
        this.setBuildingType(type)
        const cost = constructionCosts[type]
        this.deliveredWood = Number.isFinite(json.deliveredWood)
            ? Math.max(0, Math.min(cost, json.deliveredWood))
            : 0

        this.clearScaffoldCache()
        const saved = json.scaffold
        if (
            isValidScaffoldLayout(saved) &&
            saved.seed === this.seed &&
            saved.style === getScaffoldStyle(type)
        ) {
            this.scaffoldCache = { ...saved }
            this.scaffoldBase = {
                blueprint: this.blueprint,
                seed: this.seed,
                type: this.buildingType,
            }
        }
    }
}

interface ConstructionSiteJSON extends BuildingActorJSON {
    buildingType: ConstructionType
    deliveredWood: number
    constructionStage?: ConstructionStageId
    progress?: number
    scaffold?: ScaffoldLayout
}
