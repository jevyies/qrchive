/**
 * Utility helpers for media handling, orientation detection, video duration validation, and thumbnail extraction
 */

/**
 * Requests DeviceOrientationEvent permission on iOS 13+ Safari (must be called inside a user gesture).
 * Resolves to true if orientation events are allowed/available, false otherwise.
 */
let orientationPermissionState = 'unknown' // 'unknown' | 'granted' | 'denied'

export const requestDeviceOrientationPermission = async () => {
    if (typeof window === 'undefined') return false
    if (orientationPermissionState === 'granted') return true
    if (orientationPermissionState === 'denied') return false

    try {
        if (
            typeof DeviceOrientationEvent !== 'undefined' &&
            typeof DeviceOrientationEvent.requestPermission === 'function'
        ) {
            const res = await DeviceOrientationEvent.requestPermission()
            orientationPermissionState = res === 'granted' ? 'granted' : 'denied'
            return orientationPermissionState === 'granted'
        }
        orientationPermissionState = 'granted'
        return true
    } catch {
        return false
    }
}

export const getScreenOrientationAngle = () => {
    if (typeof window === 'undefined') return 0
    if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
        return ((window.screen.orientation.angle % 360) + 360) % 360
    }
    if (typeof window.orientation === 'number') {
        return ((window.orientation % 360) + 360) % 360
    }
    return 0
}

/**
 * Computes the physical upright orientation angle (0, 90, 180, 270) from DeviceOrientationEvent (beta, gamma)
 * using the gravity-projected Earth-UP vector in phone body coordinates, eliminating Euler gimbal-lock flips
 * when aiming slightly up or down.
 *
 * Angle convention (matching Screen Orientation API):
 * - 0:   Portrait upright (top of phone points up)
 * - 90:  Landscape-primary (phone tilted 90° CCW, top points left, right edge points up)
 * - 180: Portrait upside-down (bottom of phone points up)
 * - 270: Landscape-secondary (phone tilted 90° CW, top points right, left edge points up)
 *
 * Returns null if the phone is nearly flat (e.g. flat-lay shot) or sensor values are missing,
 * so the caller should keep the previous orientation.
 */
export const computePhysicalAngleFromBetaGamma = (beta, gamma, prevAngle = 0) => {
    if (typeof beta !== 'number' || typeof gamma !== 'number' || Number.isNaN(beta) || Number.isNaN(gamma)) {
        return null
    }

    const b = (beta * Math.PI) / 180
    const g = (gamma * Math.PI) / 180

    // Earth-UP (0, 0, 1) transformed into phone body frame (+X right, +Y top, +Z out of screen)
    const upX = -Math.cos(b) * Math.sin(g)
    const upY = Math.sin(b)

    const planarMag = Math.hypot(upX, upY)
    // Ignore when phone is held nearly flat (within ~27° of horizontal)
    if (planarMag < 0.45) {
        return null
    }

    const rawDeg = (Math.atan2(upX, upY) * 180) / Math.PI
    const norm = ((rawDeg % 360) + 360) % 360

    // Hysteresis around 45°/135°/225°/315° boundaries so orientation doesn't jitter
    const targets = [0, 90, 180, 270]
    const angularDist = (a, bDeg) => {
        const diff = Math.abs(a - bDeg) % 360
        return diff > 180 ? 360 - diff : diff
    }

    const distToPrev = angularDist(norm, prevAngle)
    if (distToPrev <= 55) {
        return prevAngle
    }

    let best = prevAngle
    let minDist = Infinity
    for (const t of targets) {
        const d = angularDist(norm, t)
        if (d < minDist) {
            minDist = d
            best = t
        }
    }
    return best
}

/**
 * Determines how many degrees (0, 90, 180, 270) the raw video stream is behind the physical device orientation.
 * When capturing to canvas, rotate the raw frame by `-deltaDeg` so the saved photo/video matches how the user held the phone.
 */
export const computeCaptureDeltaAngle = ({
    physicalAngle = 0,
    hasSensorReading = false,
    screenAngle = 0,
    viewportWidth = 0,
    viewportHeight = 0,
    videoWidth = 0,
    videoHeight = 0,
} = {}) => {
    const normScreen = ((screenAngle % 360) + 360) % 360
    const normPhysical = ((physicalAngle % 360) + 360) % 360
    const screenIsLandscape = viewportWidth > 0 && viewportHeight > 0 ? viewportWidth > viewportHeight : normScreen === 90 || normScreen === 270
    const videoIsLandscape = videoWidth > 0 && videoHeight > 0 ? videoWidth > videoHeight : false

    // If the browser itself rotated both viewport and camera stream into landscape,
    // the live video track is already right-side-up in landscape — never double-rotate.
    if ((normScreen === 90 || normScreen === 270) && screenIsLandscape && videoIsLandscape) {
        return 0
    }

    // If screen rotated to landscape (90 or 270):
    // - If video stream also rotated to landscape (vWidth > vHeight), streamAngle = normScreen.
    // - If video stream stayed portrait (vWidth < vHeight), streamAngle = 0 (unrotated portrait sensor).
    let streamAngle = normScreen
    if ((normScreen === 90 || normScreen === 270) && videoWidth > 0 && videoHeight > 0 && !videoIsLandscape) {
        streamAngle = 0
    } else if ((normScreen === 0 || normScreen === 180) && !screenIsLandscape && videoWidth > 0 && videoHeight > 0 && videoIsLandscape) {
        // Rare case: portrait screen but camera delivers unrotated landscape sensor frame
        streamAngle = normScreen
    }

    // Without live gravity sensor readings (e.g. desktop webcam or denied iOS motion permission),
    // align with the screen orientation (which handles auto-rotated phones cleanly and leaves desktop at 0°).
    const effectivePhysical = hasSensorReading ? normPhysical : normScreen

    // Desktop / naturally-landscape devices with screenAngle === 0 and no sensor reading stay at 0°
    if (!hasSensorReading && normScreen === 0) {
        return 0
    }

    return (((effectivePhysical - streamAngle) % 360) + 360) % 360
}

/**
 * Draws a video frame onto a canvas rotated by `-deltaDeg` (0, 90, 180, 270),
 * with optional digital zoom and selfie horizontal mirror in the final upright coordinate system.
 */
export const drawOrientedVideoFrame = (
    canvas,
    video,
    { deltaDeg = 0, isSelfie = false, zoom = 1.0, maxDimension = null } = {},
) => {
    const vWidth = video?.videoWidth || 1080
    const vHeight = video?.videoHeight || 1920
    const normDelta = ((deltaDeg % 360) + 360) % 360
    const isQuarterTurn = normDelta === 90 || normDelta === 270

    let outW = isQuarterTurn ? vHeight : vWidth
    let outH = isQuarterTurn ? vWidth : vHeight

    if (maxDimension && Math.max(outW, outH) > maxDimension) {
        const scale = maxDimension / Math.max(outW, outH)
        // Even dimensions for video encoder compatibility (H.264 / VP8)
        outW = Math.max(2, Math.round((outW * scale) / 2) * 2)
        outH = Math.max(2, Math.round((outH * scale) / 2) * 2)
    }

    if (canvas.width !== outW) canvas.width = outW
    if (canvas.height !== outH) canvas.height = outH

    const z = Math.max(1.0, Number(zoom) || 1.0)
    const sWidth = vWidth / z
    const sHeight = vHeight / z
    const sx = (vWidth - sWidth) / 2
    const sy = (vHeight - sHeight) / 2

    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.clearRect(0, 0, outW, outH)
    ctx.translate(outW / 2, outH / 2)

    if (isSelfie) {
        ctx.scale(-1, 1)
    }

    if (normDelta !== 0) {
        ctx.rotate((-normDelta * Math.PI) / 180)
    }

    const drawW = isQuarterTurn ? outH : outW
    const drawH = isQuarterTurn ? outW : outH
    ctx.drawImage(video, sx, sy, sWidth, sHeight, -drawW / 2, -drawH / 2, drawW, drawH)
    ctx.restore()

    return {
        width: outW,
        height: outH,
        orientation: outW > outH ? 'landscape' : 'portrait',
    }
}

export const isVideoFile = (file) => {
    if (!file) return false
    return Boolean(
        file.type?.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|3gp|mkv|avi)$/i.test(file.name || '')
    )
}

export const getImageDataUrl = (file) => {
    return new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = (e) => resolve(e.target?.result || '')
        reader.onerror = () => resolve('')
        reader.readAsDataURL(file)
    })
}

export const getVideoDetails = (file) => {
    return new Promise((resolve) => {
        const video = document.createElement('video')
        video.preload = 'auto'
        video.playsInline = true
        video.muted = true
        const objectUrl = URL.createObjectURL(file)
        video.src = objectUrl

        let finished = false
        let capturedThumb = ''
        const done = (result) => {
            if (finished) return
            finished = true
            resolve(result)
        }

        const captureFrame = () => {
            if (!video.videoWidth || !video.videoHeight) return ''
            try {
                const canvas = document.createElement('canvas')
                canvas.width = video.videoWidth
                canvas.height = video.videoHeight
                const ctx = canvas.getContext('2d')
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
                return canvas.toDataURL('image/jpeg', 0.85)
            } catch (e) {
                console.warn('[Media] Video thumbnail canvas failed:', e)
                return ''
            }
        }

        const timeout = setTimeout(() => {
            if (video.duration && !isNaN(video.duration) && Math.round(video.duration) <= 30) {
                done({
                    valid: true,
                    duration: video.duration,
                    thumbnailDataUrl: capturedThumb || captureFrame(),
                    videoUrl: objectUrl,
                })
                return
            }
            URL.revokeObjectURL(objectUrl)
            done({
                valid: false,
                error: `Timed out reading video "${file.name}". Please ensure it is a valid video file.`,
            })
        }, 8000)

        video.onloadeddata = () => {
            if (!capturedThumb) {
                capturedThumb = captureFrame()
            }
        }

        video.onloadedmetadata = () => {
            const duration = video.duration
            if (!duration || isNaN(duration) || Math.round(duration) > 30) {
                clearTimeout(timeout)
                URL.revokeObjectURL(objectUrl)
                done({
                    valid: false,
                    duration: duration || 0,
                    error: `Video "${file.name}" is ${Math.round(duration || 0)} seconds long. Videos must be 30 seconds or less.`,
                })
                return
            }

            // Duration is within 30 seconds (<= 30s)
            const seekTimer = setTimeout(() => {
                clearTimeout(timeout)
                done({
                    valid: true,
                    duration,
                    thumbnailDataUrl: capturedThumb || captureFrame(),
                    videoUrl: objectUrl,
                })
            }, 3500)

            video.onseeked = () => {
                clearTimeout(seekTimer)
                clearTimeout(timeout)
                const thumbnailDataUrl = captureFrame() || capturedThumb
                done({
                    valid: true,
                    duration,
                    thumbnailDataUrl,
                    videoUrl: objectUrl,
                })
            }

            try {
                video.currentTime = Math.min(0.2, Math.max(0.01, duration / 2))
            } catch {
                clearTimeout(seekTimer)
                clearTimeout(timeout)
                done({
                    valid: true,
                    duration,
                    thumbnailDataUrl: capturedThumb || captureFrame(),
                    videoUrl: objectUrl,
                })
            }
        }

        video.onerror = () => {
            clearTimeout(timeout)
            URL.revokeObjectURL(objectUrl)
            done({
                valid: false,
                error: `Failed to load video "${file.name}". Please ensure it is a supported video format.`,
            })
        }
    })
}

/**
 * Downloads a media file (photo or video) directly to the user's device.
 * Prioritizes backend proxy routes with Content-Disposition headers to bypass
 * external Cloudflare R2 CORS restrictions and prevent opening in a new tab.
 */
export const downloadMediaFile = async ({
    id = null,
    url = '',
    storageKey = '',
    fileName = '',
    defaultPrefix = 'photo',
    isVideo = false,
}) => {
    // 1. Resolve backend API base URL
    const apiBase =
        (typeof import.meta !== 'undefined' &&
            (import.meta.env?.VITE_API_BASE_URL || import.meta.env?.VITE_BACKEND_URL)) ||
        'http://localhost:3001'
    const cleanBase = apiBase.replace(/\/+$/, '')

    // 2. Build list of candidate endpoints to attempt
    const candidateUrls = []

    // Candidate A: Dedicated backend ID download route (uses R2 SDK directly + Content-Disposition)
    if (id && !isNaN(Number(id))) {
        candidateUrls.push(`${cleanBase}/api/photos/${id}/download`)
    }

    // Candidate B: Backend proxy download endpoint by storageKey or URL
    if (storageKey || url) {
        const params = new URLSearchParams()
        if (url) params.set('url', url)
        if (storageKey) params.set('key', storageKey)
        if (fileName) params.set('name', fileName)
        candidateUrls.push(`${cleanBase}/api/photos/download-file?${params.toString()}`)
    }

    // Candidate C: Direct media URL
    if (url) {
        let directUrl = url
        if (
            !directUrl.startsWith('http://') &&
            !directUrl.startsWith('https://') &&
            !directUrl.startsWith('blob:') &&
            !directUrl.startsWith('data:')
        ) {
            const cleanPath = directUrl.startsWith('/') ? directUrl : `/${directUrl}`
            directUrl = `${cleanBase}${cleanPath}`
        }
        candidateUrls.push(directUrl)
    }

    if (candidateUrls.length === 0) {
        throw new Error('Missing URL or identifier for download')
    }

    // 3. Attempt candidates in priority order
    let lastError = null
    for (const targetUrl of candidateUrls) {
        try {
            const response = await fetch(targetUrl, { mode: 'cors' })
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`)
            }

            const blob = await response.blob()
            const blobUrl = window.URL.createObjectURL(blob)

            // Determine file extension
            let ext = 'jpg'
            if (blob.type) {
                const mime = blob.type.toLowerCase()
                if (mime.includes('png')) ext = 'png'
                else if (mime.includes('webp')) ext = 'webp'
                else if (mime.includes('gif')) ext = 'gif'
                else if (mime.includes('mp4')) ext = 'mp4'
                else if (mime.includes('webm')) ext = 'webm'
                else if (mime.includes('quicktime') || mime.includes('mov')) ext = 'mov'
                else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg'
                else if (mime.includes('svg')) ext = 'svg'
            } else if (isVideo) {
                ext = 'mp4'
            } else if (targetUrl) {
                const match = targetUrl.match(/\.([a-zA-Z0-9]+)(?:\?|#|$)/)
                if (match && match[1]) ext = match[1].toLowerCase()
            }

            let finalFileName = fileName
            if (!finalFileName) {
                finalFileName = `${defaultPrefix}-${Date.now()}.${ext}`
            } else if (!/\.[a-zA-Z0-9]+$/.test(finalFileName)) {
                finalFileName = `${finalFileName}.${ext}`
            }

            const link = document.createElement('a')
            link.href = blobUrl
            link.download = finalFileName
            document.body.appendChild(link)
            link.click()
            document.body.removeChild(link)

            setTimeout(() => {
                window.URL.revokeObjectURL(blobUrl)
            }, 2000)

            return finalFileName
        } catch (err) {
            lastError = err
            // Try next candidate endpoint
        }
    }

    // 4. Fallback: If blob fetch is blocked across all endpoints, trigger direct anchor download on backend proxy
    const fallbackUrl = candidateUrls[0] || url
    const link = document.createElement('a')
    link.href = fallbackUrl
    link.download = fileName || `${defaultPrefix}-${Date.now()}.jpg`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    return fileName
}

