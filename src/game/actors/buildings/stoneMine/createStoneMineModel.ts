import { Box3, Mesh, Vector3, type Group } from 'three'
import { loadGLTF } from '+helpers/three'
import mineModelUrl from './models/stylized_gold_mine.glb?url'

export function createStoneMineModel(): Promise<Group> {
    return loadGLTF(mineModelUrl).then((root) => {
        root.name = 'Stone mine'
        root.updateMatrixWorld(true)

        const bounds = new Box3().setFromObject(root)
        const size = bounds.getSize(new Vector3())
        const horizontalSize = Math.max(size.x, size.z)

        if (!Number.isFinite(horizontalSize) || horizontalSize <= 0) {
            throw new Error('Stone mine GLB has invalid dimensions')
        }

        const scale = 7.2 / horizontalSize
        const center = bounds.getCenter(new Vector3())

        root.scale.multiplyScalar(scale)
        root.position.set(
            -center.x * scale,
            -bounds.min.y * scale,
            -center.z * scale,
        )

        root.traverse((object) => {
            if (object instanceof Mesh) {
                object.castShadow = true
                object.receiveShadow = true
            }
        })

        root.updateMatrixWorld(true)
        return root
    })
}
