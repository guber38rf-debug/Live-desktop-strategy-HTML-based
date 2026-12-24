/**
 * Общий перечень ресурсов поселения.
 *
 * Food — не складской ресурс: это потребность жителей,
 * которая покрывается запасами мяса, рыбы и овощей.
 */
export const ResourceType = {
    Wood: 'wood',
    Stone: 'stone',
    Meat: 'meat',
    Fish: 'fish',
    Vegetables: 'vegetables',
    Morale: 'morale',
    Gold: 'gold',
} as const

export type ResourceType = (typeof ResourceType)[keyof typeof ResourceType]

export type FoodResourceType =
    | typeof ResourceType.Meat
    | typeof ResourceType.Fish
    | typeof ResourceType.Vegetables

export type ResourceCategory = 'material' | 'food' | 'population' | 'currency'

export interface ResourceDefinition {
    label: string
    category: ResourceCategory
    implemented: boolean
}

export const resourceDefinitions: Record<ResourceType, ResourceDefinition> = {
    [ResourceType.Wood]: {
        label: 'Древесина',
        category: 'material',
        implemented: true,
    },
    [ResourceType.Stone]: {
        label: 'Камень',
        category: 'material',
        implemented: false,
    },
    [ResourceType.Meat]: {
        label: 'Мясо',
        category: 'food',
        implemented: true,
    },
    [ResourceType.Fish]: {
        label: 'Рыба',
        category: 'food',
        implemented: true,
    },
    [ResourceType.Vegetables]: {
        label: 'Овощи',
        category: 'food',
        implemented: false,
    },
    [ResourceType.Morale]: {
        label: 'Мораль',
        category: 'population',
        implemented: false,
    },
    [ResourceType.Gold]: {
        label: 'Золото',
        category: 'currency',
        implemented: false,
    },
}
