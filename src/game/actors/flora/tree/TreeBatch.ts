import {
    type BufferGeometry,
    type Group,
    InstancedMesh,
    type Matrix4,
    type Raycaster,
} from 'three'
import { type MeshStandardNodeMaterial } from 'three/webgpu'

import { type TreeActor } from './TreeActor'

export interface TreeSlot {
    index: number
    tree: TreeActor
}

export class TreeBatch {
    private mesh: InstancedMesh
    private slots: TreeSlot[] = []

    constructor(
        private parent: Group,
        private geometry: BufferGeometry,
        private material: MeshStandardNodeMaterial,
    ) {
        this.mesh = this.createMesh(16)
    }

    private createMesh(capacity: number) {
        const geometry = this.geometry.clone()
        const mesh = new InstancedMesh(geometry, this.material, capacity)
        // Three.js uploads DynamicDrawUsage attributes even when their version is unchanged.
        mesh.count = 0
        mesh.visible = false
        // Trees do not cast or receive dynamic shadows.
        // Instance bounds are recalculated after matrix changes.
        mesh.castShadow = false
        mesh.receiveShadow = false
        mesh.frustumCulled = true
        this.parent.add(mesh)
        return mesh
    }

    public add(tree: TreeActor): TreeSlot {
        const index = this.slots.length
        if (index === this.mesh.instanceMatrix.count) {
            const previous = this.mesh
            this.mesh = this.createMesh(index * 2)
            this.mesh.instanceMatrix.array.set(previous.instanceMatrix.array)
            this.release(previous)
        }
        const slot = { index, tree }
        this.slots.push(slot)
        this.mesh.count = this.slots.length
        this.mesh.visible = true
        return slot
    }

    public remove(slot: TreeSlot) {
        const last = this.slots.pop()!
        if (last !== slot) {
            this.mesh.instanceMatrix.copyAt(
                slot.index,
                this.mesh.instanceMatrix,
                last.index,
            )
            this.mesh.instanceMatrix.addUpdateRange(
                slot.index * 16,
                16,
            )
            this.mesh.instanceMatrix.needsUpdate = true
            last.index = slot.index
            this.slots[last.index] = last
        }
        this.mesh.count = this.slots.length
        this.mesh.visible = this.mesh.count > 0
    }

    public setMatrix(slot: TreeSlot, matrix: Matrix4) {
        this.mesh.setMatrixAt(slot.index, matrix)
        this.mesh.boundingSphere = null
        this.mesh.instanceMatrix.addUpdateRange(slot.index * 16, 16)
        this.mesh.instanceMatrix.needsUpdate = true
    }

    public pick(raycaster: Raycaster) {
        if (!this.mesh.visible) return
        this.mesh.updateWorldMatrix(true, false)
        for (const hit of raycaster.intersectObject(this.mesh, false)) {
            const tree =
                hit.instanceId === undefined
                    ? undefined
                    : this.slots[hit.instanceId]?.tree
            if (tree && !tree.isDead()) return { tree, distance: hit.distance }
        }
    }

    private release(mesh: InstancedMesh) {
        mesh.removeFromParent()
        mesh.dispose()
        mesh.geometry.dispose()
    }

    public destroy() {
        this.release(this.mesh)
        this.geometry.dispose()
    }
}
