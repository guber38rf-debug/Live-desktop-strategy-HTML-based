import { generateWorld } from './src/game/world/generateWorld.ts'

const a = generateWorld(18)
const b = generateWorld(18)
const [W, H] = a.getSize()
let diffs = 0
for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const ta = a.tiles[y]![x]!
        const tb = b.tiles[y]![x]!
        if (ta.type !== tb.type || ta.height !== tb.height || ta.treeChance !== tb.treeChance || ta.color !== tb.color) {
            diffs++
            if (diffs <= 15) {
                console.log(`diff at ${x},${y}: type ${ta.type}=>${tb.type} h ${ta.height.toFixed(3)}=>${tb.height.toFixed(3)} tc ${ta.treeChance}=>${tb.treeChance} color ${ta.color}=>${tb.color} prevA=${ta.previousTile?.type} prevB=${tb.previousTile?.type}`)
            }
        }
    }
}
console.log('total diffs', diffs)
console.log('platform', JSON.stringify(a.platform))
