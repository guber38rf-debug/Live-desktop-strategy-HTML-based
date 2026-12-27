import { generateWorld } from './src/game/world/generateWorld.ts'

const a = generateWorld(18).toJSON()
const b = generateWorld(18).toJSON()
const sa = JSON.stringify(a)
const sb = JSON.stringify(b)
console.log('equal?', sa === sb)
console.log('len a', sa.length, 'len b', sb.length)
if (sa !== sb) {
    for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
        if (sa[i] !== sb[i]) {
            console.log('first diff at', i, 'a:', sa.slice(Math.max(0,i-40), i+40))
            console.log('                         b:', sb.slice(Math.max(0,i-40), i+40))
            break
        }
    }
}
console.log('platform a', JSON.stringify(a.platform))
console.log('platform b', JSON.stringify(b.platform))
