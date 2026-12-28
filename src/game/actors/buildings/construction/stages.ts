export type ConstructionStageId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7

export interface ConstructionStageDefinition {
    id: ConstructionStageId
    key: string
    label: string
    /** Fraction of the total wood cost at which the stage starts. */
    start: number
    /** Fraction of the total wood cost at which the next stage starts. */
    end: number
}

export const constructionStages: readonly ConstructionStageDefinition[] = [
    {
        id: 0,
        key: 'site-preparation',
        label: 'Site preparation',
        start: 0,
        end: 0.06,
    },
    {
        id: 1,
        key: 'first-posts',
        label: 'First scaffolding posts',
        start: 0.06,
        end: 0.16,
    },
    {
        id: 2,
        key: 'scaffold-frame',
        label: 'Scaffolding frame',
        start: 0.16,
        end: 0.28,
    },
    {
        id: 3,
        key: 'beams-and-decks',
        label: 'Scaffolding beams and decks',
        start: 0.28,
        end: 0.38,
    },
    {
        id: 4,
        key: 'walls',
        label: 'Walls and foundations',
        start: 0.38,
        end: 0.7,
    },
    {
        id: 5,
        key: 'roof',
        label: 'Roof and decorations',
        start: 0.7,
        end: 0.86,
    },
    {
        id: 6,
        key: 'complete-building',
        label: 'Building complete',
        start: 0.86,
        end: 0.9,
    },
    {
        id: 7,
        key: 'scaffold-dismantle',
        label: 'Scaffolding dismantling',
        start: 0.9,
        end: 1,
    },
]

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))
const lerp = (from: number, to: number, t: number) => from + (to - from) * t

export interface ConstructionVisualState {
    progress: number
    stage: ConstructionStageId
    stageDefinition: ConstructionStageDefinition
    /** 0..1 progress of scaffold assembly over the start of the project. */
    scaffoldAssembly: number
    /** 0..1 progress of scaffold dismantling during the final stage. */
    scaffoldDismantle: number
    /** 0..1 reveal of the actual building geometry from foundation to roof. */
    buildingReveal: number
}

export function getConstructionStage(progress: number): ConstructionStageId {
    const value = clamp01(progress)
    for (const stage of constructionStages) {
        if (value < stage.end) return stage.id
    }
    return 7
}

export function getConstructionVisualState(
    progressValue: number,
): ConstructionVisualState {
    const progress = clamp01(progressValue)
    const stage = getConstructionStage(progress)
    const stageDefinition = constructionStages[stage]!

    // Scaffolding is erected first, before the building rises inside it.
    const scaffoldAssembly = clamp01((progress - 0.02) / 0.34)

    // The building is revealed from its lowest course to its roof between the
    // start of the wall stage and the end of the roof stage.
    let buildingReveal = 0
    if (progress > 0.38 && progress < 0.7) {
        buildingReveal = lerp(0, 0.68, (progress - 0.38) / (0.7 - 0.38))
    } else if (progress >= 0.7 && progress < 0.86) {
        buildingReveal = lerp(0.68, 1, (progress - 0.7) / (0.86 - 0.7))
    } else if (progress >= 0.86) {
        buildingReveal = 1
    }

    // Once the building is complete, the scaffold is removed from top to bottom.
    const scaffoldDismantle = clamp01((progress - 0.9) / 0.1)

    return {
        progress,
        stage,
        stageDefinition,
        scaffoldAssembly,
        scaffoldDismantle,
        buildingReveal,
    }
}
