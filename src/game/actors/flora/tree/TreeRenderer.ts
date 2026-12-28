import { config } from '+config'
import { TREE_BARK_COLOR } from '+game/const'
import { type Actor } from '+game/core/Actor'
import { type Game } from '+game/Game'
import { applyOcclusionDither } from '+game/renderer/lib/occlusionDither'
import { ActorType, type ClockInfo, type Renderable } from '+game/types'
import { seededRandom } from '+helpers/random'
import { updateObjectPosition } from '+helpers/three'

import {
    type BufferGeometry,
    Color,
    CylinderGeometry,
    Euler,
    Group,
    LinearSRGBColorSpace,
    Object3D,
    Quaternion,
    type Raycaster,
    SphereGeometry,
    Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshStandardNodeMaterial } from 'three/webgpu'

import { type TreeActor } from './TreeActor'
import { TreeBatch, type TreeSlot } from './TreeBatch'
import { loadTreeModelAssets, disposeTreeModelAsset, type TreeModelKind } from './TreeModelLoader'

// The crown props up the fallen trunk.
const fallenAngle = (80 * Math.PI) / 180
const fallDamage = 10
const fallDuration = 0.95
const standingLean = (18 * Math.PI) / 180
const treeSizes = [1, 0.85, 1.2]

const forks = [
    { start: 1.15, tip: new Vector3(1.5, 2.55, 0), radius: 0.85 },
    { start: 1.65, tip: new Vector3(0.75, 3.15, -1.55), radius: 0.75 },
    { start: 0.95, tip: new Vector3(0.9, 2.25, 1.5), radius: 0.8 },
]

function createTreeModel(branchCount: number) {
    const trunk = new CylinderGeometry(0.2, 0.4, 3, 3).translate(0, 1.5, 0)
    const crown = new SphereGeometry(1.5, 5, 4).translate(0, 3.6, 0)
    const detailedCrown = new SphereGeometry(1.5, 7, 5).translate(0, 3.6, 0)
    const leanAxis = new Vector3()
    if (branchCount === 0) return { trunk, crown, detailedCrown, leanAxis }

    const wood: BufferGeometry[] = [trunk]
    const foliage: BufferGeometry[] = [crown]
    const detailedFoliage: BufferGeometry[] = [detailedCrown]
    const up = new Vector3(0, 1, 0)
    for (const { start, tip, radius } of forks.slice(0, branchCount)) {
        const base = new Vector3(0, start, 0)
        const direction = tip.clone().sub(base)
        const rotation = new Quaternion().setFromUnitVectors(
            up,
            direction.clone().normalize(),
        )
        const midpoint = base.lerp(tip, 0.5)
        wood.push(
            new CylinderGeometry(0.09, 0.22, direction.length(), 3)
                .applyQuaternion(rotation)
                .translate(midpoint.x, midpoint.y, midpoint.z),
        )
        foliage.push(
            new SphereGeometry(radius, 5, 4).translate(tip.x, tip.y + 0.2, tip.z),
        )
        detailedFoliage.push(
            new SphereGeometry(radius, 7, 5).translate(tip.x, tip.y + 0.2, tip.z),
        )
        // Rotating around this axis tilts the trunk away from the branch tips.
        leanAxis.x -= tip.z
        leanAxis.z += tip.x
    }

    const model = {
        trunk: mergeGeometries(wood),
        crown: mergeGeometries(foliage),
        detailedCrown: mergeGeometries(detailedFoliage),
        leanAxis: leanAxis.normalize(),
    }
    for (const part of [...wood, ...foliage, ...detailedFoliage]) part.dispose()
    return model
}

interface TreeFall {
    axis: Vector3
    twist: number
    time: number
}

interface TreeInstance {
    tree: TreeActor
    slots: [TreeBatch, TreeSlot][]
    rotation: Euler
    scale: Vector3
    leanAxis: Vector3
    height: number
    fall?: TreeFall
}

export class TreeRenderer implements Renderable {
    public actorType: ActorType = ActorType.Tree

    // Both meshes share a pivot at the base of the trunk.
    private boughMaterial = applyOcclusionDither(
        new MeshStandardNodeMaterial({
            color: new Color().setHex(TREE_BARK_COLOR, LinearSRGBColorSpace),
            metalness: 0.8,
            roughness: 1,
        }),
    )

    private coronaMaterial = applyOcclusionDither(
        new MeshStandardNodeMaterial({
            color: new Color().setHex(0x2c420b, LinearSRGBColorSpace),
            metalness: 0.8,
            roughness: 0.9,
            flatShading: true,
        }),
    )

    public group = new Group()
    private dummy = new Object3D()
    // Procedural geometry is kept only for non-browser tests.
    // The game uses the authored GLB assets and never creates temporary trees.
    private batches =
        typeof window === 'undefined'
            ? [0, 1, 2, 3].map((branchCount) => {
                  const { trunk, crown, detailedCrown, leanAxis } =
                      createTreeModel(branchCount)
                  return {
                      trunk: new TreeBatch(this.group, trunk, this.boughMaterial),
                      crown: new TreeBatch(this.group, crown, this.coronaMaterial),
                      detailedCrown: new TreeBatch(
                          this.group,
                          detailedCrown,
                          this.coronaMaterial,
                      ),
                      leanAxis,
                  }
              })
            : []
    private modelBatches: Record<TreeModelKind, TreeBatch[]> = {
        pine: [],
        broadleaf: [],
    }
    private modelMaterials: MeshStandardNodeMaterial[] = []
    private modelsReady = false
    private destroyed = false
    private trees = new Map<TreeActor, TreeInstance>()
    private falling = new Set<TreeInstance>()
    private terrainDirty = false
    private unsubscribe: (() => void)[]

    constructor(public game: Game) {
        for (const tree of game.findActorsByType(this.actorType)) this.addTree(tree)
        this.unsubscribe = [
            game.emitter.on('actorAdded', ({ data }) => this.addTree(data)),
            game.emitter.on('actorRemoved', ({ data }) => this.removeTree(data)),
            game.emitter.on('treeDamaged', ({ data }) => this.updateDamage(data)),
            game.world.emitter.on('tailUpdate', () => {
                this.terrainDirty = true
            }),
        ]

        // Tests and non-browser environments keep the synchronous fallback.
        if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
            void this.loadModels()
        }
    }

    private async loadModels() {
        try {
            const assets = await loadTreeModelAssets()
            if (this.destroyed) {
                disposeTreeModelAsset(assets.pine)
                disposeTreeModelAsset(assets.broadleaf)
                return
            }

            for (const kind of ['pine', 'broadleaf'] as const) {
                const asset = assets[kind]
                for (const part of asset.parts) {
                    const modelMaterial = new MeshStandardNodeMaterial().copy(part.material)

                    if (kind === 'broadleaf') {
                        const partName = part.name.toLowerCase()
                        const isLeaves = partName.includes('leav')

                        modelMaterial.color.setHex(
                            isLeaves ? 0x496b2d : 0x65452e,
                            LinearSRGBColorSpace,
                        )
                        modelMaterial.metalness = 0
                        modelMaterial.roughness = 1
                    }

                    const material = applyOcclusionDither(modelMaterial)
                    this.modelMaterials.push(material)
                    this.modelBatches[kind].push(
                        new TreeBatch(this.group, part.geometry, material),
                    )
                }
            }

            // The batch now owns each source geometry. Dispose only source materials.
            for (const asset of [assets.pine, assets.broadleaf]) {
                for (const part of asset.parts) part.material.dispose()
            }

            this.modelsReady = true

            for (const instance of this.trees.values()) {
                const kind = Math.floor(instance.tree.seed) % 2 === 0 ? 'pine' : 'broadleaf'
                this.replaceWithModel(instance, kind)
            }
        } catch (error) {
            console.warn('Tree GLB loading failed; trees will remain hidden.', error)
        }
    }

    private replaceWithModel(instance: TreeInstance, kind: TreeModelKind) {
        for (const [batch, slot] of instance.slots) batch.remove(slot)
        instance.slots = []
        instance.leanAxis.set(0, 0, 0)

        for (const batch of this.modelBatches[kind]) {
            const slot = batch.add(instance.tree)
            instance.slots.push([batch, slot])
        }

        this.updateGroundPosition(instance)
        this.writePose(instance)
    }

    private addTree = (actor: Actor) => {
        if (actor.type !== this.actorType || actor.isDead()) return
        const tree = actor as TreeActor
        if (this.trees.has(tree)) return

        // Use separate digits of the saved seed for size and branch count.
        const seed = Math.floor(tree.seed)
        const size = treeSizes[seed % treeSizes.length]!
        const branchCount = Math.floor(seed / treeSizes.length) % this.batches.length
        const rnd = seededRandom(tree.seed)
        const scale = size * config.renderer.tileSize
        const treeScale = new Vector3(
            rnd(0.8, 1.5) * scale,
            rnd(1, 1.5) * scale,
            rnd(0.8, 1.5) * scale,
        )
        const tilt = branchCount === 0 ? 1 / Math.PI : 0
        const rotation = new Euler(
            rnd(-0.5, 0.5) * tilt,
            rnd(-Math.PI, Math.PI),
            rnd(-0.5, 0.5) * tilt,
        )
        const slots: [TreeBatch, TreeSlot][] = []
        const fallback = this.batches[branchCount]
        if (fallback) {
            const canopy = size > 1 ? fallback.detailedCrown : fallback.crown
            slots.push([fallback.trunk, fallback.trunk.add(tree)])
            slots.push([canopy, canopy.add(tree)])
        }
        const instance: TreeInstance = {
            tree,
            slots,
            rotation,
            scale: treeScale,
            leanAxis: fallback?.leanAxis.clone() ?? new Vector3(),
            height: this.game.world.getTile(tree.position).height,
        }
        this.trees.set(tree, instance)
        if (this.modelsReady) {
            const kind = Math.floor(tree.seed) % 2 === 0 ? 'pine' : 'broadleaf'
            this.replaceWithModel(instance, kind)
        }
        this.updateDamage(tree)
        this.updateGroundPosition(instance)
        this.writePose(instance)
    }

    private removeTree = (actor: Actor) => {
        const tree = actor as TreeActor
        const instance = this.trees.get(tree)
        if (!instance) return

        this.falling.delete(instance)
        this.trees.delete(tree)
        for (const [batch, slot] of instance.slots) batch.remove(slot)
    }

    private updateDamage = (tree: TreeActor) => {
        if (tree.isDead()) {
            this.removeTree(tree)
            return
        }
        const instance = this.trees.get(tree)
        if (instance && !instance.fall && tree.maxHp - tree.hp >= fallDamage) {
            this.falling.add(instance)
        }
    }

    private updateGroundPosition(instance: TreeInstance) {
        updateObjectPosition(this.dummy, instance.tree.position, instance.height)
    }

    public render({ deltaTime }: ClockInfo) {
        if (this.terrainDirty) {
            this.terrainDirty = false
            for (const instance of this.trees.values()) {
                const { height } = this.game.world.getTile(instance.tree.position)
                if (height === instance.height) continue

                instance.height = height
                this.updateGroundPosition(instance)
                if (!this.falling.has(instance)) this.writePose(instance)
            }
        }

        for (const instance of this.falling) {
            instance.fall ??= this.startFall(instance)
            instance.fall.time = Math.min(instance.fall.time + deltaTime, fallDuration)
            this.writePose(instance)
            if (instance.fall.time === fallDuration) this.falling.delete(instance)
        }
    }

    private startFall(instance: TreeInstance): TreeFall {
        const rnd = seededRandom(instance.tree.seed ^ 0x6a09e667)
        const direction = rnd(0, Math.PI * 2)
        return {
            axis: new Vector3(Math.sin(direction), 0, Math.cos(direction)),
            twist: rnd(-0.35, 0.35),
            time: 0,
        }
    }

    private writePose(instance: TreeInstance) {
        const { dummy } = this
        const { fall, leanAxis, rotation, scale, tree, height } = instance
        updateObjectPosition(dummy, tree.position, height)
        dummy.scale.copy(scale)
        dummy.rotation.copy(rotation)

        const progress = fall ? this.applyFall(fall) : 0
        if (leanAxis.lengthSq() > 0)
            dummy.rotateOnAxis(leanAxis, standingLean * (1 - progress))

        dummy.updateMatrix()
        for (const [batch, slot] of instance.slots) batch.setMatrix(slot, dummy.matrix)
    }

    private applyFall(fall: TreeFall) {
        const progress = (fall.time / fallDuration) ** 2
        this.dummy.rotateOnWorldAxis(fall.axis, fallenAngle * progress)
        this.dummy.rotateY(fall.twist * progress)
        return progress
    }

    public pick(raycaster: Raycaster) {
        let closest: ReturnType<TreeBatch['pick']>
        for (const { trunk, crown, detailedCrown } of this.batches) {
            for (const batch of [trunk, crown, detailedCrown]) {
                const hit = batch.pick(raycaster)
                if (hit && (!closest || hit.distance < closest.distance)) closest = hit
            }
        }
        for (const batches of Object.values(this.modelBatches)) {
            for (const batch of batches) {
                const hit = batch.pick(raycaster)
                if (hit && (!closest || hit.distance < closest.distance)) closest = hit
            }
        }
        return closest?.tree
    }

    public destroy() {
        this.destroyed = true
        for (const off of this.unsubscribe) off()
        this.trees.clear()
        this.falling.clear()
        for (const { trunk, crown, detailedCrown } of this.batches) {
            trunk.destroy()
            crown.destroy()
            detailedCrown.destroy()
        }
        for (const batches of Object.values(this.modelBatches)) {
            for (const batch of batches) batch.destroy()
        }
        for (const material of this.modelMaterials) material.dispose()
        this.boughMaterial.dispose()
        this.coronaMaterial.dispose()
    }
}
