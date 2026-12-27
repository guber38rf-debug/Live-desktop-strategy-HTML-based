import { Box3, Mesh, Vector3, type Group } from 'three'
import { loadGLTF } from '+helpers/three'

import towerModelUrl from './models/free_stone_mage_tower.glb?url'

// Target height of the finished tower in world units. The model is scaled
// uniformly to this height so its proportions (and the embedded materials)
// are preserved, then re-centered so its base sits at y = 0 and its footprint
// is centred at x = 0, z = 0.
const TARGET_HEIGHT = 23.1

export function createMageTowerModel(): Promise<Group> {
    return loadGLTF(towerModelUrl).then((root) => {
        root.name = 'Mage tower'
        root.updateMatrixWorld(true)

        const bounds = new Box3().setFromObject(root)
        const size = bounds.getSize(new Vector3())

        if (!Number.isFinite(size.x) || size.x <= 0 || !Number.isFinite(size.y) || size.y <= 0 || !Number.isFinite(size.z) || size.z <= 0) {
            throw new Error('Mage tower GLB has invalid dimensions')
        }

        const scale = TARGET_HEIGHT / size.y
        const center = bounds.getCenter(new Vector3())

        root.scale.setScalar(scale)
        // Put the base at y = 0 and centre the footprint at x = 0, z = 0.
        root.position.set(
            -center.x * scale,
            -bounds.min.y * scale - size.y * scale * 0.10,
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
