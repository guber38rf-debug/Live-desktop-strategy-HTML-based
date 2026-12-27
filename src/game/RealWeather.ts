export type RealWeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow'

export interface RealWeatherSnapshot {
    temperature: number | null
    weather: RealWeatherKind
    updatedAt: number | null
}

const STORAGE_KEY = 'medieval-real-weather-v1'
const REFRESH_INTERVAL = 15 * 60 * 1000

let snapshot: RealWeatherSnapshot = {
    temperature: null,
    weather: 'clear',
    updatedAt: null,
}

let started = false
let lastCoordinates: { latitude: number; longitude: number } | null = null
let retryTimer: ReturnType<typeof setTimeout> | undefined

function loadSavedWeather() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY)
        if (!saved) return
        const value = JSON.parse(saved) as RealWeatherSnapshot
        if (
            typeof value.temperature === 'number' &&
            ['clear', 'cloudy', 'rain', 'snow'].includes(value.weather)
        ) {
            snapshot = value
        }
    } catch {
        // Keep the current snapshot if local storage is unavailable.
    }
}

function classifyWeather(code: number): RealWeatherKind {
    if (code === 0) return 'clear'
    if (code === 1 || code === 2 || code === 3 || code === 45 || code === 48) {
        return 'cloudy'
    }
    if (
        (code >= 51 && code <= 67) ||
        (code >= 80 && code <= 82) ||
        (code >= 95 && code <= 99)
    ) {
        return 'rain'
    }
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
        return 'snow'
    }
    return 'cloudy'
}

async function fetchWeather(latitude: number, longitude: number) {
    try {
        const url = new URL('https://api.open-meteo.com/v1/forecast')
        url.searchParams.set('latitude', String(latitude))
        url.searchParams.set('longitude', String(longitude))
        url.searchParams.set('current', 'temperature_2m,weather_code')
        url.searchParams.set('timezone', 'auto')

        const response = await fetch(url.toString(), {
            signal: AbortSignal.timeout(12000),
        })
        if (!response.ok) throw new Error(`Weather request failed: ${response.status}`)

        const data = await response.json()
        const temperature = Number(data.current?.temperature_2m)
        const code = Number(data.current?.weather_code)
        if (!Number.isFinite(temperature) || !Number.isFinite(code)) {
            throw new Error('Invalid weather response')
        }

        snapshot = {
            temperature,
            weather: classifyWeather(code),
            updatedAt: Date.now(),
        }
        console.info('[RealWeather] Updated:', snapshot)

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
        } catch {
            // Weather remains available for the current session.
        }
    } catch (error) {
        console.warn('[RealWeather] Update failed; keeping last saved weather.', error)
        scheduleRetry()
    }
}

function scheduleRetry() {
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = setTimeout(locateAndUpdate, 30000)
}

function locateAndUpdate() {
    if (!navigator.geolocation) {
        console.warn('[RealWeather] Device geolocation is not available.')
        return
    }

    navigator.geolocation.getCurrentPosition(
        position => {
            const coordinates = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
            }
            lastCoordinates = coordinates
            console.info('[RealWeather] Location received.')
            void fetchWeather(coordinates.latitude, coordinates.longitude)
        },
        error => {
            console.warn('[RealWeather] Location failed:', error.code, error.message)
            if (lastCoordinates) {
                void fetchWeather(lastCoordinates.latitude, lastCoordinates.longitude)
            } else {
                scheduleRetry()
            }
        },
        {
            enableHighAccuracy: false,
            timeout: 15000,
            maximumAge: 300000,
        },
    )
}

export const realWeather = {
    start() {
        if (started || typeof navigator === 'undefined') return
        started = true
        if (typeof localStorage !== 'undefined') loadSavedWeather()
        locateAndUpdate()
        setInterval(locateAndUpdate, REFRESH_INTERVAL)
    },

    getSnapshot(): RealWeatherSnapshot {
        return snapshot
    },
}

