import { config } from '+config'
import { ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { BuildingBatch, type BuildingSlot } from '+game/renderer/lib/BuildingBatch'
import {
    type BuildingModel,
    type BuildingPrimitive,
} from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, ActorType, type ClockInfo } from '+game/types'
import { rotationIndexToDeg } from '+helpers/math'

import { type Camera, Matrix4 } from 'three'

import { type ConstructionSiteActor } from './ConstructionSiteActor'
import { getScaffoldModel, type ScaffoldLayout, type ScaffoldModel } from './scaffolding'
import { getStagedBuildingModel, type StagedBuildingModel } from './stagedModel'

interface InstanceRef {
    batch: BuildingBatch
    slot: BuildingSlot
    local: Matrix4
}

interface SitePlacement {
    matrix: Matrix4
    outlined: boolean
    progress: number
    staged?: StagedBuildingModel
    stagedVersion: number
    scaffold?: ScaffoldModel
    scaffoldKey: string
    buildingBands: InstanceRef[][]
    scaffoldRefs: (InstanceRef | undefined)[]
}

type ModelBlueprint = ActorBlueprint & { buildingModel?: BuildingModel }

const scaffoldCache = new WeakMap<ActorBlueprint, Map<string, ScaffoldModel>>()

function getBlueprintModel(blueprint: ActorBlueprint) {
    return (blueprint as ModelBlueprint).buildingModel
}

function getScaffoldKey(
    type: ConstructionSiteActor['buildingType'],
    layout: ScaffoldLayout,
) {
    return [
        type,
        layout.version,
        layout.style,
        layout.minX,
        layout.maxX,
        layout.minZ,
        layout.maxZ,
        layout.height,
        layout.levels,
        layout.levelHeight,
        layout.margin,
        layout.variant,
    ].join(':')
}

function getCachedScaffoldModel(actor: ConstructionSiteActor) {
    const layout = actor.getScaffoldLayout()
    const key = getScaffoldKey(actor.buildingType, layout)
    let variants = scaffoldCache.get(actor.blueprint)
    if (!variants) {
        variants = new Map()
        scaffoldCache.set(actor.blueprint, variants)
    }
    let model = variants.get(key)
    if (!model) {
        model = getScaffoldModel(actor.buildingType, actor.blueprint, actor.seed, layout)
        variants.set(key, model)
    }
    return { key, model }
}

export class ConstructionSiteRenderer extends ActorRenderer<ConstructionSiteActor> {
    public actorType = ActorType.ConstructionSite

    private placements = new Map<ConstructionSiteActor, SitePlacement>()
    private batches = new Map<string, BuildingBatch>()
    private outlinedBatches = new Map<string, BuildingBatch>()
    private matrix = new Matrix4()

    public render(clockInfo: ClockInfo, camera?: Camera) {
        super.render(clockInfo, camera)
        const outline =
            config.postProcessing.postprocessingEnabled &&
            config.postProcessing.outlineEnabled
        const selected = new Set(outline ? this.player.selectedActors : [])

        for (const [actor, group] of this.actorGroupMap) {
            let placement = this.placements.get(actor)
            if (!placement) {
                placement = {
                    matrix: new Matrix4(),
                    outlined: false,
                    progress: -1,
                    staged: getStagedBuildingModel(
                        getBlueprintModel(actor.blueprint),
                        actor.seed,
                    ),
                    stagedVersion: 0,
                    scaffoldKey: '',
                    buildingBands: [],
                    scaffoldRefs: [],
                }
                this.placements.set(actor, placement)
            }

            group.rotation.y = rotationIndexToDeg(actor.rotation)
            group.updateMatrix()

            const matrixChanged = !placement.matrix.equals(group.matrix)
            if (matrixChanged) {
                placement.matrix.copy(group.matrix)
                this.rewriteRefs(placement)
            }

            const outlined = selected.has(actor)
            if (placement.outlined !== outlined) {
                this.releaseAll(placement)
                placement.outlined = outlined
                placement.progress = -1
            }

            const { key: scaffoldKey, model: scaffold } = getCachedScaffoldModel(actor)
            if (placement.scaffoldKey !== scaffoldKey) {
                this.releaseScaffold(placement)
                placement.scaffold = scaffold
                placement.scaffoldKey = scaffoldKey
                placement.scaffoldRefs = Array.from({
                    length: scaffold.pieces.length,
                })
                placement.progress = -1
            }

            const staged = getStagedBuildingModel(
                getBlueprintModel(actor.blueprint),
                actor.seed,
            )
            if (staged !== placement.staged) placement.staged = staged
            if (staged?.ready && placement.stagedVersion !== staged.version) {
                this.releaseBuilding(placement)
                placement.stagedVersion = staged.version
                placement.progress = -1
            }

            const progress = actor.constructionProgress
            if (placement.progress !== progress) {
                placement.progress = progress
                const visual = actor.visualState
                this.syncBuilding(placement, visual.buildingReveal)
                this.syncScaffold(
                    placement,
                    visual.scaffoldAssembly,
                    visual.scaffoldDismantle,
                )
            }
        }

        for (const batch of this.batches.values()) batch.flush()
        for (const batch of this.outlinedBatches.values()) batch.flush()
        this.removeEmptyBatches(this.batches)
        this.removeEmptyBatches(this.outlinedBatches)
    }

    public getSelectedGroups() {
        return Array.from(this.outlinedBatches.values(), ({ mesh }) => mesh).filter(
            (mesh) => mesh.count > 0,
        )
    }

    protected onRemoveActor(actor: ConstructionSiteActor) {
        super.onRemoveActor(actor)
        const placement = this.placements.get(actor)
        if (placement) this.releaseAll(placement)
        this.placements.delete(actor)
    }

    public destroy() {
        super.destroy()
        for (const batch of this.batches.values()) batch.destroy()
        for (const batch of this.outlinedBatches.values()) batch.destroy()
        this.batches.clear()
        this.outlinedBatches.clear()
        this.placements.clear()
    }

    private syncBuilding(placement: SitePlacement, reveal: number) {
        const staged = placement.staged
        const bands = staged?.ready ? staged.bands : []
        const visibleBands =
            reveal <= 0 || !bands.length
                ? 0
                : Math.min(bands.length, Math.max(1, Math.ceil(reveal * bands.length)))

        while (placement.buildingBands.length > visibleBands) {
            const band = placement.buildingBands.pop()
            if (band) this.releaseRefs(band)
        }
        while (placement.buildingBands.length < visibleBands) {
            const band = bands[placement.buildingBands.length]
            if (!band) break
            placement.buildingBands.push(
                band.map((primitive) => this.addPrimitive(placement, primitive)),
            )
        }
    }

    private syncScaffold(placement: SitePlacement, assembly: number, dismantle: number) {
        const pieces = placement.scaffold?.pieces ?? []
        if (placement.scaffoldRefs.length !== pieces.length) {
            placement.scaffoldRefs.length = pieces.length
        }
        const eps = 1e-9
        for (let index = 0; index < pieces.length; index++) {
            const piece = pieces[index]!
            const active = piece.assembly <= assembly + eps && dismantle < piece.removal
            const ref = placement.scaffoldRefs[index]
            if (active && !ref) {
                placement.scaffoldRefs[index] = this.addPrimitive(placement, piece)
            } else if (!active && ref) {
                ref.batch.remove(ref.slot)
                placement.scaffoldRefs[index] = undefined
            }
        }
    }

    private addPrimitive(
        placement: SitePlacement,
        primitive: BuildingPrimitive,
    ): InstanceRef {
        const batch = this.getBatch(primitive.mesh, placement.outlined)
        const slot = batch.add(
            this.matrix.multiplyMatrices(placement.matrix, primitive.matrix),
        )
        return { batch, slot, local: primitive.matrix }
    }

    private rewriteRefs(placement: SitePlacement) {
        for (const band of placement.buildingBands) {
            for (const ref of band) this.writeRef(placement, ref)
        }
        for (const ref of placement.scaffoldRefs) {
            if (ref) this.writeRef(placement, ref)
        }
    }

    private writeRef(placement: SitePlacement, ref: InstanceRef) {
        ref.batch.write(
            ref.slot,
            this.matrix.multiplyMatrices(placement.matrix, ref.local),
        )
    }

    private releaseRefs(refs: InstanceRef[]) {
        for (const ref of refs) ref.batch.remove(ref.slot)
        refs.length = 0
    }

    private releaseBuilding(placement: SitePlacement) {
        for (const band of placement.buildingBands) this.releaseRefs(band)
        placement.buildingBands.length = 0
    }

    private releaseScaffold(placement: SitePlacement) {
        for (const ref of placement.scaffoldRefs) {
            if (ref) ref.batch.remove(ref.slot)
        }
        placement.scaffoldRefs.length = 0
    }

    private releaseAll(placement: SitePlacement) {
        this.releaseBuilding(placement)
        this.releaseScaffold(placement)
    }

    private getBatch(source: BuildingPrimitive['mesh'], outlined: boolean) {
        const materials = Array.isArray(source.material)
            ? source.material
            : [source.material]
        const key = [
            source.geometry.id,
            materials.map(({ id }) => id).join(','),
            source.castShadow ? 1 : 0,
            source.receiveShadow ? 1 : 0,
        ].join(':')
        const batches = outlined ? this.outlinedBatches : this.batches
        let batch = batches.get(key)
        if (!batch) {
            batch = new BuildingBatch(this.group, source)
            batches.set(key, batch)
        }
        return batch
    }

    private removeEmptyBatches(batches: Map<string, BuildingBatch>) {
        for (const [key, batch] of batches) {
            if (batch.size > 0) continue
            batch.destroy()
            batches.delete(key)
        }
    }
}
