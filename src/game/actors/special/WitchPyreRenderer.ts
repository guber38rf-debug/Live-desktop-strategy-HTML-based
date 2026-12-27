import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { ActorType } from '+game/types'
import { type Tile } from '+game/world/Tile'
import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry } from 'three'
import { type WitchPyreActor } from './WitchPyreActor'

const FIRE = 0xff7628

export class WitchPyreRenderer extends ActorRenderer<WitchPyreActor> {
    public actorType = ActorType.WitchPyre
    private logGeometry = new CylinderGeometry(0.09, 0.12, 1.35, 7)
    private logMaterial = new MeshStandardMaterial({ color: 0x68432a, roughness: 1 })
    private flameGeometry = new OctahedronGeometry(1)
    private flameMaterial = new MeshStandardMaterial({ color: FIRE, emissive: FIRE, emissiveIntensity: 2.8, roughness: 0.45 })

    public createActorModel(actor: WitchPyreActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize)
        for (let i = 0; i < 4; i++) {
            const log = new Mesh(this.logGeometry, this.logMaterial)
            log.rotation.z = Math.PI / 2
            log.rotation.y = (i * Math.PI) / 4
            log.position.y = 0.16 + i * 0.11
            log.castShadow = true
            model.add(log)
        }
        const flame = new Mesh(this.flameGeometry, this.flameMaterial)
        flame.scale.set(0.34, 0.62, 0.34)
        flame.position.y = 0.82
        model.add(flame)
        group.add(model)
        this.addLocalLight(group, { color: FIRE, intensity: 3.2, range: 14, position: [0, 0.9, 0], nightOnly: false })
        return { group, interactionShape }
    }

    public destroy() {
        super.destroy()
        for (const actor of this.actorGroupMap.keys()) this.onRemoveActor(actor)
        this.logGeometry.dispose()
        this.logMaterial.dispose()
        this.flameGeometry.dispose()
        this.flameMaterial.dispose()
    }
}
