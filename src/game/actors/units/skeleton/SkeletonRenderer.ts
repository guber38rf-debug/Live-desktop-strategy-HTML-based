import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { WalkableActorRenderer } from '+game/renderer/lib/WalkableActorRenderer'
import { ActorType, type ClockInfo } from '+game/types'
import { type Tile } from '+game/world/Tile'

import {
    BoxGeometry,
    Group,
    MathUtils,
    Mesh,
    MeshStandardMaterial,
    type Object3D,
    SphereGeometry,
} from 'three'

import { type SkeletonActor } from './SkeletonActor'

interface SkeletonGait {
    x: number
    z: number
    phase: number
    blend: number
    leftLeg: Group
    rightLeg: Group
    leftArm: Group
    rightArm: Group
    body: Group
}

const boneColor = 0xd8d1bd
const oldBoneColor = 0xb9b19a
const socketColor = 0x24201a
const rustColor = 0x5c5144

export class SkeletonRenderer extends WalkableActorRenderer<SkeletonActor> {
    public actorType = ActorType.Skeleton

    private readonly boneMaterial = new MeshStandardMaterial({
        color: boneColor,
        roughness: 0.9,
    })
    private readonly oldBoneMaterial = new MeshStandardMaterial({
        color: oldBoneColor,
        roughness: 1,
    })
    private readonly socketMaterial = new MeshStandardMaterial({
        color: socketColor,
        roughness: 1,
    })
    private readonly rustMaterial = new MeshStandardMaterial({
        color: rustColor,
        roughness: 0.8,
        metalness: 0.35,
    })

    private readonly spineGeometry = new BoxGeometry(0.22, 0.52, 0.16)
    private readonly pelvisGeometry = new BoxGeometry(0.28, 0.14, 0.18)
    private readonly skullGeometry = new SphereGeometry(0.15, 8, 6)
    private readonly jawGeometry = new BoxGeometry(0.17, 0.08, 0.14)
    private readonly socketGeometry = new BoxGeometry(0.055, 0.055, 0.03)
    private readonly limbGeometry = new BoxGeometry(0.1, 0.72, 0.11)
    private readonly footGeometry = new BoxGeometry(0.11, 0.07, 0.2)
    private readonly armGeometry = new BoxGeometry(0.085, 0.62, 0.095)
    private readonly handGeometry = new BoxGeometry(0.12, 0.1, 0.12)
    private readonly swordGeometry = new BoxGeometry(0.055, 0.78, 0.035)
    private readonly guardGeometry = new BoxGeometry(0.22, 0.055, 0.055)
    private readonly gaits = new WeakMap<SkeletonActor, SkeletonGait>()

    public destroy() {
        super.destroy()
        for (const geometry of [
            this.spineGeometry,
            this.pelvisGeometry,
            this.skullGeometry,
            this.jawGeometry,
            this.socketGeometry,
            this.limbGeometry,
            this.footGeometry,
            this.armGeometry,
            this.handGeometry,
            this.swordGeometry,
            this.guardGeometry,
        ]) {
            geometry.dispose()
        }
        this.boneMaterial.dispose()
        this.oldBoneMaterial.dispose()
        this.socketMaterial.dispose()
        this.rustMaterial.dispose()
    }

    public createActorModel(actor: SkeletonActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize)

        const mesh = (
            geometry: BoxGeometry | SphereGeometry,
            material: MeshStandardMaterial,
            x: number,
            y: number,
            z: number,
        ) => {
            const part = new Mesh(geometry, material)
            part.position.set(x, y, z)
            part.castShadow = true
            part.receiveShadow = true
            return part
        }

        const body = new Group()
        body.position.y = 0.9
        model.add(body)

        body.add(mesh(this.pelvisGeometry, this.oldBoneMaterial, 0, 0, 0))
        body.add(mesh(this.spineGeometry, this.boneMaterial, 0, 0.35, 0))
        const skull = mesh(this.skullGeometry, this.boneMaterial, 0, 0.78, 0.02)
        skull.scale.set(1, 1.05, 0.95)
        body.add(skull)
        body.add(mesh(this.jawGeometry, this.oldBoneMaterial, 0, 0.65, 0.07))
        body.add(
            mesh(this.socketGeometry, this.socketMaterial, -0.055, 0.82, 0.125),
        )
        body.add(
            mesh(this.socketGeometry, this.socketMaterial, 0.055, 0.82, 0.125),
        )

        const makeLeg = (side: number) => {
            const pivot = new Group()
            pivot.position.set(side * 0.1, 0.02, 0)
            pivot.add(mesh(this.limbGeometry, this.oldBoneMaterial, 0, -0.34, 0))
            pivot.add(
                mesh(this.footGeometry, this.oldBoneMaterial, 0, -0.72, 0.055),
            )
            body.add(pivot)
            return pivot
        }

        const makeArm = (side: number, withSword: boolean) => {
            const pivot = new Group()
            pivot.position.set(side * 0.19, 0.56, 0)
            pivot.add(mesh(this.armGeometry, this.boneMaterial, 0, -0.27, 0))
            pivot.add(mesh(this.handGeometry, this.oldBoneMaterial, 0, -0.61, 0))
            if (withSword) {
                const sword = mesh(
                    this.swordGeometry,
                    this.rustMaterial,
                    0,
                    -1.02,
                    0.08,
                )
                pivot.add(sword)
                const guard = mesh(
                    this.guardGeometry,
                    this.rustMaterial,
                    0,
                    -0.65,
                    0.08,
                )
                pivot.add(guard)
            }
            body.add(pivot)
            return pivot
        }

        const leftLeg = makeLeg(-1)
        const rightLeg = makeLeg(1)
        const leftArm = makeArm(-1, false)
        const rightArm = makeArm(1, true)

        group.add(model)

        this.gaits.set(actor, {
            x: group.position.x,
            z: group.position.z,
            phase: Math.random() * Math.PI * 2,
            blend: 0,
            leftLeg,
            rightLeg,
            leftArm,
            rightArm,
            body,
        })

        return { group, interactionShape }
    }

    protected override onRemoveActor(actor: SkeletonActor) {
        this.gaits.delete(actor)
        super.onRemoveActor(actor)
    }

    protected override getFacingTarget(actor: SkeletonActor) {
        return actor.getFacingTarget()
    }

    protected override poseCorpse(
        actor: SkeletonActor,
        model: Object3D,
        progress: number,
    ) {
        const side = actor.seed % 2 < 1 ? -1 : 1
        const fall = MathUtils.smoothstep(progress, 0, 0.9)
        model.rotation.set(0, 0, ((side * Math.PI) / 2) * fall)
        model.position.set(
            side * 0.25 * fall * config.renderer.tileSize,
            0.08 * fall * config.renderer.tileSize,
            0,
        )
    }

    protected override updatePosition(clockInfo: ClockInfo) {
        super.updatePosition(clockInfo)
        const { deltaTime } = clockInfo
        if (deltaTime <= 0) return

        for (const [actor, { position }] of this.actorGroupMap) {
            const gait = this.gaits.get(actor)
            if (!gait) continue
            const distance = Math.hypot(position.x - gait.x, position.z - gait.z)
            gait.x = position.x
            gait.z = position.z

            const speed = distance / (deltaTime * config.renderer.tileSize)
            const moving = MathUtils.smoothstep(speed, 0.08, 2.5)
            gait.blend = MathUtils.damp(gait.blend, moving, 12, deltaTime)
            const cyclesPerSecond = Math.min(speed / 0.7, 4)
            gait.phase =
                (gait.phase + cyclesPerSecond * deltaTime * Math.PI * 2) %
                (Math.PI * 2)

            const swing = Math.sin(gait.phase) * 0.5 * gait.blend
            gait.leftLeg.rotation.x = swing
            gait.rightLeg.rotation.x = -swing
            gait.leftArm.rotation.x = -swing * 0.75
            gait.rightArm.rotation.x = swing * 0.55 - 0.12
            gait.body.position.y =
                0.9 + (1 - Math.cos(gait.phase * 2)) * 0.018 * gait.blend
        }
    }
}
