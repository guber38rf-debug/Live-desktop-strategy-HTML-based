import { type Color } from 'three'

// Terrain palettes are authored as linear RGB colors. Texture maps already carry
// the surface color, so turn the palette into a tint centered around white while
// preserving its hue and relative brightness variation.
export function normalizeTerrainTint(
    color: Color,
    hueStrength = 0.55,
    referenceLuma = 0.22,
) {
    const luma = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722
    const inverse = 1 / Math.max(luma, 0.001)
    const brightness = Math.min(
        1.3,
        Math.max(0.7, Math.pow(luma / referenceLuma, 0.35)),
    )
    color.setRGB(
        ((1 - hueStrength) + hueStrength * color.r * inverse) * brightness,
        ((1 - hueStrength) + hueStrength * color.g * inverse) * brightness,
        ((1 - hueStrength) + hueStrength * color.b * inverse) * brightness,
    )
    return color
}
