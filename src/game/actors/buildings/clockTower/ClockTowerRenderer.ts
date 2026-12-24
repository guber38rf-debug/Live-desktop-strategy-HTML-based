import { ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { type ClockInfo, ActorType } from '+game/types'
import { type Camera, Group, Mesh, MeshStandardMaterial } from 'three'
import { type ClockTowerActor } from './ClockTowerActor'
import { clockTowerBlueprint } from './ClockTowerBlueprint'

interface ClockParts {
    hours: Group[]
    minutes: Group[]
    faces: Mesh[]
}

export class ClockTowerRenderer extends ActorRenderer<ClockTowerActor> {
    public actorType = ActorType.ClockTower

    private clocks = new Map<ClockTowerActor, ClockParts>()
    private lastSecond = -1

    public createActorModel(actor: ClockTowerActor, tile: Parameters<
        ActorRenderer<ClockTowerActor>['createActorModel']
    >[1]) {
        const result = super.createActorModel(actor, tile)
        const { model, promise } = clockTowerBlueprint.buildingModel.createModel(actor.seed)

        result.group.add(model)
        this.addLocalLight(result.group, {
            color: 0xffb45b,
            intensity: 3,
            range: 12,
            position: [0, 6.5, -1.8],
        })

        const parts: ClockParts = { hours: [], minutes: [], faces: [] }
        this.clocks.set(actor, parts)

        void promise.then(() => {
            if (this.clocks.get(actor) !== parts) return
            model.traverse((object) => {
                if (object instanceof Group && object.name === 'clock-hour-hand') {
                    parts.hours.push(object)
                } else if (object instanceof Group && object.name === 'clock-minute-hand') {
                    parts.minutes.push(object)
                } else if (object instanceof Mesh && object.name === 'clock-face') {
                    parts.faces.push(object)
                }
            })
        })

        return result
    }

    public render(clockInfo: ClockInfo, camera?: Camera) {
        super.render(clockInfo, camera)

        const nowMs = Date.now()
        const second = Math.floor(nowMs / 1000)

        if (second !== this.lastSecond) {
            this.lastSecond = second
            const now = new Date(nowMs)
            const seconds = now.getSeconds()
            const minutes = now.getMinutes()
            const hours = now.getHours() % 12

            const minuteAngle = ((minutes + seconds / 60) / 60) * Math.PI * 2
            const hourAngle = ((hours + minutes / 60 + seconds / 3600) / 12) * Math.PI * 2

            for (const parts of this.clocks.values()) {
                for (const hand of parts.hours) hand.rotation.z = -hourAngle
                for (const hand of parts.minutes) hand.rotation.z = -minuteAngle
            }
        }

        const glow = this.game.isNight ? 1.5 : 0
        for (const parts of this.clocks.values()) {
            for (const face of parts.faces) {
                if (face.material instanceof MeshStandardMaterial) {
                    face.material.emissiveIntensity = glow
                }
            }
        }
    }

    protected onRemoveActor(actor: ClockTowerActor) {
        this.clocks.delete(actor)
        super.onRemoveActor(actor)
    }

    public destroy() {
        this.clocks.clear()
        super.destroy()
    }
}
