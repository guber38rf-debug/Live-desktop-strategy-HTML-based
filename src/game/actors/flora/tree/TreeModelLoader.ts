import {
    Box3,
    type BufferGeometry,
    type Material,
    Mesh,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export type TreeModelKind = 'pine' | 'broadleaf'

export interface TreeModelPart {
    name: string
    geometry: BufferGeometry
    material: Material
}

export interface TreeModelAsset {
    kind: TreeModelKind
    parts: TreeModelPart[]
    height: number
}

const targetHeight = 5.1

const loader = new GLTFLoader()

function disposeParts(parts: TreeModelPart[]) {
    const materials = new Set<Material>()

    for (const part of parts) {
        part.geometry.dispose()
        materials.add(part.material)
    }

    for (const material of materials) material.dispose()
}

async function loadModel(
    kind: TreeModelKind,
    fileName: string,
): Promise<TreeModelAsset> {
    const url = `${import.meta.env.BASE_URL}models/trees/${fileName}`
    const gltf = await loader.loadAsync(url)
    const parts: TreeModelPart[] = []

    try {
        gltf.scene.updateMatrixWorld(true)

        gltf.scene.traverse((object) => {
            if (!(object instanceof Mesh)) return

            if (Array.isArray(object.material)) {
                throw new Error(
                    `Tree model "${fileName}" has multiple materials on mesh "${object.name}"`,
                )
            }

            const geometry = object.geometry.clone()
            geometry.applyMatrix4(object.matrixWorld)

            // GLB node transforms already convert the source model to Y-up.
            // matrixWorld above includes those transforms.
            geometry.computeBoundingBox()

            parts.push({
                name: object.name,
                geometry,
                material: object.material,
            })
        })

        if (parts.length === 0) {
            throw new Error(`Tree model "${fileName}" contains no meshes`)
        }

        const bounds = new Box3()

        for (const part of parts) {
            part.geometry.computeBoundingBox()
            if (part.geometry.boundingBox) {
                bounds.union(part.geometry.boundingBox)
            }
        }

        const sourceHeight = bounds.max.y - bounds.min.y

        if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) {
            throw new Error(`Tree model "${fileName}" has invalid dimensions`)
        }

        const scale = targetHeight / sourceHeight
        const offsetX = (bounds.min.x + bounds.max.x) / 2
        const offsetY = bounds.min.y
        const offsetZ = (bounds.min.z + bounds.max.z) / 2

        for (const part of parts) {
            part.geometry.scale(scale, scale, scale)
            part.geometry.translate(
                -offsetX * scale,
                -offsetY * scale,
                -offsetZ * scale,
            )
            part.geometry.computeBoundingSphere()
        }

        return {
            kind,
            parts,
            height: targetHeight,
        }
    } catch (error) {
        disposeParts(parts)
        throw error
    }
}

export async function loadTreeModelAssets(): Promise<{
    pine: TreeModelAsset
    broadleaf: TreeModelAsset
}> {
    const pine = await loadModel('pine', 'pine_tree.glb')

    try {
        const broadleaf = await loadModel(
            'broadleaf',
            'optimized/broadleaf_lod0_512.glb',
        )

        return { pine, broadleaf }
    } catch (error) {
        disposeParts(pine.parts)
        throw error
    }
}

export function disposeTreeModelAsset(asset: TreeModelAsset) {
    disposeParts(asset.parts)
}
